"""Validate catalog imports at transaction end."""
from alembic import op

revision = "014"
down_revision = "013"


def upgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM products p JOIN product_variants v USING(product_id)
                       GROUP BY p.product_id HAVING p.base_price <> min(v.price)) THEN
                RAISE EXCEPTION 'Inconsistent catalog prices before 014';
            END IF;
        END $$;
        CREATE FUNCTION check_catalog_price() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE pid integer;
        BEGIN
            FOR pid IN SELECT DISTINCT id FROM unnest(ARRAY[OLD.product_id, NEW.product_id]) id
                       WHERE id IS NOT NULL ORDER BY id
            LOOP
                PERFORM 1 FROM products WHERE product_id = pid FOR NO KEY UPDATE;
                IF (SELECT base_price FROM products WHERE product_id = pid)
                    <> (SELECT min(price) FROM product_variants WHERE product_id = pid) THEN
                    RAISE EXCEPTION 'Inconsistent product base price' USING ERRCODE = '23514';
                END IF;
            END LOOP;
            RETURN NULL;
        END $$;
        CREATE CONSTRAINT TRIGGER validate_product_price AFTER INSERT OR UPDATE OF base_price
        ON products DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_catalog_price();
        CREATE CONSTRAINT TRIGGER validate_variant_price AFTER INSERT OR DELETE OR UPDATE OF price, product_id
        ON product_variants DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_catalog_price();
    """)


def downgrade():
    op.execute("DROP TRIGGER validate_variant_price ON product_variants")
    op.execute("DROP TRIGGER validate_product_price ON products")
    op.execute("DROP FUNCTION check_catalog_price()")
