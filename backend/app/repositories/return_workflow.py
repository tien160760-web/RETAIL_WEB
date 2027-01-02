"""Read-only branch shutdown checks for return and refund workflows."""

from sqlalchemy import and_, exists, or_, select

from app.models import Order, Payment, Refund, Return, ReturnItem


def has_unsettled_returns(db, branch_id: int) -> bool:
    # BranchService holds the branch FOR UPDATE before this check. Return
    # creation/processing takes a shared branch lock before changing workflow
    # state, so no work can appear after this check. Do not lock orders or
    # returns here: those operations acquire their order lock first.
    open_returns = db.scalar(select(exists().where(
        Return.return_branch_id == branch_id,
        or_(
            Return.status.in_(("REQUESTED", "APPROVED")),
            and_(
                Return.status == "COMPLETED",
                Return.items.any(ReturnItem.refund_amount > 0),
                ~Return.refund.has(Refund.status == "COMPLETED"),
            ),
        ),
    )))
    if open_returns:
        return True

    # Cancelled paid orders use the same staff refund endpoint, but have no
    # return record. Unpaid or fully refunded cancellations are terminal.
    return bool(db.scalar(select(exists().where(
        Order.branch_id == branch_id,
        Order.order_status == "CANCELLED",
        Order.payment_status.in_(("PAID", "REFUND_PENDING")),
        Order.total_amount > 0,
        Order.payments.any(and_(Payment.status == "SUCCESS", Payment.amount > 0)),
        ~Order.refunds.any(and_(
            Refund.return_id.is_(None), Refund.status == "COMPLETED"
        )),
    ))))
