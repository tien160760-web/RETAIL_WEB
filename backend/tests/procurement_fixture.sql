INSERT INTO branches(branch_code,branch_name,address) VALUES ('V2-A','A','Test'),('V2-B','B','Test');
INSERT INTO users(username,email,password_hash,full_name)
SELECT 'fixture'||i,'test'||i||'@example.invalid','!', 'Test' FROM generate_series(1,4) i;
INSERT INTO categories(category_name,slug) VALUES ('Test','test');
INSERT INTO products(category_id,product_name,slug,base_price) VALUES (1,'Test','test',10);
INSERT INTO product_variants(product_id,sku,price,cost_price) VALUES (1,'SKU-A',10,5),(1,'SKU-B',20,10);
INSERT INTO suppliers(supplier_code,supplier_name,phone) VALUES ('SUP','Test supplier','0900000000');
INSERT INTO purchase_orders(po_number,supplier_id,branch_id,created_by,total_amount)
VALUES ('PO-01',1,1,1,35);
INSERT INTO purchase_order_items(po_id,variant_id,ordered_qty,unit_cost,line_total)
VALUES (1,1,3,5,15),(1,2,2,10,20);
INSERT INTO inventory_levels(branch_id,variant_id,on_hand_qty,reserved_qty,reorder_level)
VALUES (1,1,4,1,3),(2,1,12,0,1);
INSERT INTO stock_movements(branch_id,variant_id,movement_type,reference_type,reference_id,qty_change,balance_after)
VALUES (1,1,'OPENING_BALANCE','fixture',1,4,4),(2,1,'OPENING_BALANCE','fixture',2,12,12);
