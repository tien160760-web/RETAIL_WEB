import base64
import json
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from uuid import NAMESPACE_URL, uuid4, uuid5

from fastapi import HTTPException
from PIL import Image
from sqlalchemy import select

from app.core.exceptions import AppException
from app.models import (
    Branch,
    Order,
    Refund,
    Return,
    ReturnItem,
    Role,
    StockMovement,
    User,
    UserBranchAccess,
    UserRole,
)
from app.services.stock import lock_stock, require_access


def window_days():
    value = os.getenv("RETURN_WINDOW_DAYS", "")
    return (
        int(value)
        if value.isascii() and value.isdigit() and len(value) <= 6 and int(value) > 0
        else None
    )


MAX_EVIDENCE_BYTES = 2 * 1024**2
MAX_EVIDENCE_PIXELS = 8_000_000
MAX_EVIDENCE_BASE64 = 4 * ((MAX_EVIDENCE_BYTES + 2) // 3)


def sanitize(encoded):
    try:
        # Bound the allocation before decoding untrusted Base64.
        if len(encoded) > MAX_EVIDENCE_BASE64:
            raise ValueError
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > MAX_EVIDENCE_BYTES:
            raise ValueError
        # Restrict all decoding to PNG/JPEG. Verify structure (including PNG
        # checksums) before reopening and fully decoding the pixels.
        with Image.open(BytesIO(raw), formats=["PNG", "JPEG"]) as image:
            if (
                image.format not in ("PNG", "JPEG")
                or image.width * image.height > MAX_EVIDENCE_PIXELS
                or getattr(image, "is_animated", False)
                or getattr(image, "n_frames", 1) != 1
            ):
                raise ValueError
            image.verify()
        with Image.open(BytesIO(raw), formats=["PNG", "JPEG"]) as image:
            image.load()
            rgb = image.convert("RGB")
            rgb.info.clear()
            rgb.thumbnail((1600, 1600))
            output = BytesIO()
            rgb.save(output, "JPEG", quality=85)
            return base64.b64encode(output.getvalue()).decode("ascii")
    except (ValueError, OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise AppException("INVALID_IMAGE", "Ảnh PNG/JPEG không hợp lệ", 422) from exc

def conflict(message):
    raise AppException("RETURN_CONFLICT", message, 409)


def find_order(db, order_id, scope):
    # All writes for an order serialize here before reading returns or refunds.
    order = db.scalar(
        select(Order).where(Order.order_id == order_id, scope).with_for_update()
    )
    if order is None:
        raise HTTPException(404, "Không tìm thấy đơn hoặc phiếu")
    return order


def lock_branch_active(db, branch):
    # Lock after the order, before staff or inventory, through commit.
    return db.scalar(
        select(Branch.is_active)
        .where(Branch.branch_id == branch)
        .with_for_update(read=True)
    )


def lock_staff_scope(db, actor, branch):
    # Follow staff assignment's Branch -> User -> access order. Read scalars
    # from PostgreSQL because JWT dependencies loaded these before the wait.
    if not lock_branch_active(db, branch):
        raise AppException("FORBIDDEN", "Chi nhánh đã ngừng hoạt động", 403)
    enabled = db.scalar(
        select(User.is_active).where(User.user_id == actor).with_for_update(read=True)
    )
    roles = db.scalars(
        select(Role.role_name)
        .join(UserRole)
        .where(UserRole.user_id == actor)
        .with_for_update(read=True, of=UserRole)
    ).all()
    branches = db.scalars(
        select(UserBranchAccess.branch_id)
        .where(UserBranchAccess.user_id == actor)
        .with_for_update(read=True)
    ).all()
    if not enabled or roles != ["SALES_STAFF"] or branches != [branch]:
        raise AppException("FORBIDDEN", "Phân công không hợp lệ", 403)
    require_access(db, actor, branch, "RETURN_PROCESS")


def staff_record(db, id, user):
    branch = user.branch_accesses[0].branch_id
    scope = (Return.return_id == id, Return.return_branch_id == branch)
    order_id = select(Return.order_id).where(*scope).scalar_subquery()
    order = find_order(db, order_id, Order.branch_id == branch)
    record = db.scalar(
        select(Return)
        .where(*scope, Return.order_id == order.order_id)
        .with_for_update()
    )
    if record is None:
        raise HTTPException(404, "Không tìm thấy phiếu")
    lock_staff_scope(db, user.user_id, order.branch_id)
    return record


def used(order, *, completed_only=False):
    counts = Counter()
    for record in order.returns:
        for line in record.items:
            if record.status == "COMPLETED":
                counts[line.order_item_id] += line.received_qty or 0
            elif not completed_only and record.status in ("REQUESTED", "APPROVED"):
                counts[line.order_item_id] += line.requested_qty
    return counts


def create(db, user, data):
    images = [sanitize(img) for img in data.evidence_images]
    order = find_order(db, data.order_id, Order.customer_user_id == user.user_id)
    number = f"RT-{uuid4().hex}"
    if data.request_id:
        number = (
            "RT-"
            + uuid5(
                NAMESPACE_URL,
                f"returns/{user.user_id}/{order.order_id}/{data.request_id}",
            ).hex
        )
        prior = next((r for r in order.returns if r.return_number == number), None)
        if prior:

            def quantities(items):
                return sorted((i.order_item_id, i.requested_qty) for i in items)

            if (
                prior.customer_user_id != user.user_id
                or prior.reason != data.reason
                or quantities(prior.items) != quantities(data.items)
                or prior.evidence_images != json.dumps(images)
            ):
                conflict("Mã yêu cầu đã sử dụng")
            return prior
    days = window_days()
    if days is None:
        raise AppException(
            "RETURN_POLICY_UNSET", "Chưa cấu hình thời hạn trả hàng", 503
        )
    if not lock_branch_active(db, order.branch_id):
        conflict("Chi nhánh nhận hàng đã ngừng hoạt động")
    shipment = order.shipment
    if (
        order.order_status != "COMPLETED"
        or not shipment
        or shipment.shipping_status != "DELIVERED"
        or not shipment.delivered_at
    ):
        conflict("Đơn chưa giao thành công")
    if (
        not timedelta(0)
        <= datetime.now(timezone.utc) - shipment.delivered_at
        <= timedelta(days=days)
    ):
        conflict("Ngoài thời hạn trả hàng")
    lines = {i.order_item_id: i for i in order.items}
    counts = used(order)
    record = Return(
        return_number=number,
        order_id=order.order_id,
        customer_user_id=user.user_id,
        return_branch_id=order.branch_id,
        reason=data.reason,
        evidence_images=json.dumps(images),
    )
    for req in data.items:
        item = lines.pop(req.order_item_id, None)
        if not item or counts[req.order_item_id] + req.requested_qty > item.quantity:
            conflict("Dòng hàng không hợp lệ hoặc vượt số lượng còn lại")
        record.items.append(ReturnItem(variant_id=item.variant_id, **req.model_dump()))
    db.add(record)
    db.flush()
    return record


def review(record, user, data):
    if record.status != "REQUESTED":
        conflict("Phiếu đã xử lý")
    if (data.status == "REJECTED") != bool(data.rejection_reason):
        raise AppException("INVALID_REASON", "Chỉ và luôn ghi lý do khi từ chối", 422)
    record.status = data.status
    record.rejection_reason = data.rejection_reason
    record.processed_by_staff_id = user.user_id


def allocations(order):
    # Differences of rounded cumulative amounts keep the final cent on the order.
    gross = order.subtotal_amount
    net = gross - order.discount_amount
    if sum(i.line_total for i in order.items) != gross:
        conflict("Tổng dòng hàng không khớp đơn")
    previous = running = Decimal(0)
    result = {}
    for item in sorted(order.items, key=lambda i: i.order_item_id):
        running += item.line_total
        amount = (
            (running * net / gross).quantize(Decimal(".01"), ROUND_HALF_UP)
            if gross
            else Decimal(0)
        )
        result[item.order_item_id] = amount - previous
        previous = amount
    return result


def receive(db, record, user, data):
    if record.status != "APPROVED":
        conflict("Phiếu không ở trạng thái chờ nhận")
    lines = {i.order_item_id: i for i in record.items}
    if len(lines) != len(data.items) or not any(i.received_qty for i in data.items):
        conflict("Cần ghi đủ dòng và nhận ít nhất một sản phẩm")
    order = record.order
    amounts = allocations(order)
    counts = used(order, completed_only=True)
    stock = Counter()
    for req in data.items:
        key = req.order_item_id
        line = lines.pop(key, None)
        if not line or not req.restock_qty <= req.received_qty <= line.requested_qty:
            conflict("Số lượng nhận hoặc nhập kho không hợp lệ")
        sold = line.order_item
        if (
            sold.order_id != order.order_id
            or sold.variant_id != line.variant_id
            or counts[key] + req.received_qty > sold.quantity
        ):
            conflict("Dòng hàng không khớp đơn")
        line.received_qty = req.received_qty
        line.restock_qty = req.restock_qty
        if req.received_qty:
            line.item_condition = (
                "GOOD"
                if req.restock_qty == req.received_qty
                else "DAMAGED"
                if not req.restock_qty
                else "MIXED"
            )

        def share(qty, amount=amounts[key], quantity=sold.quantity):
            return (amount * qty / quantity).quantize(Decimal(".01"), ROUND_HALF_UP)

        line.refund_amount = share(counts[key] + req.received_qty) - share(counts[key])
        if req.restock_qty:
            stock[line.variant_id] += req.restock_qty
    if stock:
        levels = lock_stock(db, order.branch_id, stock, create=True)
        for variant, qty in stock.items():
            level = levels[variant]
            if level.on_hand_qty + qty > 2_147_483_647:
                conflict("Số lượng tồn kho sau khi nhận vượt giới hạn")
            level.on_hand_qty += qty
            db.add(
                StockMovement(
                    branch_id=order.branch_id,
                    variant_id=variant,
                    movement_type="RETURN_RESTOCK",
                    reference_type="returns",
                    reference_id=record.return_id,
                    qty_change=qty,
                    balance_after=level.on_hand_qty,
                    created_by=user.user_id,
                )
            )
    record.status = "COMPLETED"
    record.processed_by_staff_id = user.user_id


def refund(db, order, record, user, attempt):
    if (
        record
        and record.status != "COMPLETED"
        or not record
        and order.order_status != "CANCELLED"
    ):
        conflict("Chưa đủ điều kiện hoàn tiền")
    key = record.return_id if record else None
    existing = next((r for r in order.refunds if r.return_id == key), None)
    if existing and existing.status == "COMPLETED":
        return existing
    paid = min(
        order.total_amount,
        sum(p.amount for p in order.payments if p.status == "SUCCESS"),
    )
    remaining = paid - sum(r.amount for r in order.refunds if r.status == "COMPLETED")
    amount = sum(i.refund_amount for i in record.items) if record else remaining
    if amount <= 0 or amount > remaining:
        conflict("Vượt số tiền còn có thể hoàn hoặc chưa thu tiền")
    row = existing or Refund(order_id=order.order_id, return_id=key)
    row.amount = amount
    row.refund_method = "ORIGINAL_PAYMENT_METHOD"
    row.processed_by = user.user_id
    row.transaction_ref = f"MOCK-{uuid4().hex}"
    row.status = "FAILED" if attempt.simulate_failure else "COMPLETED"
    row.refunded_at = None if attempt.simulate_failure else datetime.now(timezone.utc)
    if row.status == "COMPLETED" and amount == remaining:
        order.payment_status = "REFUNDED"
    elif not record:
        order.payment_status = "REFUND_PENDING"
    db.add(row)
    db.flush()
    return row
