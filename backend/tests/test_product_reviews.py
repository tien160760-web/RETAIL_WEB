from sales_fixture import SalesCase, concurrent


class ReviewTests(SalesCase):
    def review(self, item=1, actor=5, product=1, rating=5, comment="  Đúng mẫu  ", status=201):
        data = {"order_item_id": item, "rating": rating, "comment": comment}
        return self.call("POST", f"products/{product}/reviews", data, actor=actor, status=status)

    def test_ownership_and_delivery(self):
        self.review(actor=None, status=401)
        self.review(actor=4, status=403)
        self.review(status=404)
        self.buy()
        self.review(status=409)
        self.deliver()
        self.review(actor=6, status=404)
        self.review(product=2, status=404)
        self.sql("UPDATE shipments SET shipping_status='DELIVERY_FAILED'")
        self.review(status=409)
        self.assertEqual(self.rows("SELECT count(*) FROM product_reviews"), [(0,)])

    def test_boundaries_and_duplicate(self):
        self.buy()
        self.deliver()
        for rating in (0, 6, 2.5, True, "5"):
            with self.subTest(rating=rating):
                self.review(rating=rating, status=422)
        for text in (" ", "a" * 2001, "a\x00b", None):
            self.review(comment=text, status=422)
        self.review(item=0, status=422)
        self.review(rating=1, comment="x" * 2000)
        self.review(status=409)
        self.assertEqual(self.rows("SELECT rating FROM product_reviews"), [(1,)])

    def test_concurrent_same_line(self):
        self.buy()
        self.deliver()
        results = concurrent(lambda: self.review(status=None), lambda: self.review(status=None))
        self.assertEqual(sorted(r.status_code for r in results), [201, 409])
        rejected = next(r for r in results if r.status_code == 409)
        self.assertEqual(rejected.json()["error"]["code"], "ALREADY_REVIEWED")
        self.assertEqual(self.rows("SELECT order_item_id,product_id,user_id FROM product_reviews"), [(1, 1, 5)])

    def test_public_privacy_and_personal_history(self):
        for customer in (5, 6, 5):
            order = self.buy(actor=customer)
            self.deliver(order)
            saved = self.review(item=order, actor=customer)
            self.assertEqual(saved["comment"], "Đúng mẫu")
        result = self.call("GET", "products/1/reviews?page=2&page_size=1", actor=None)
        self.assertEqual((result["total"], len(result["items"])), (3, 1))
        self.assertEqual(set(result["items"][0]), {"product_id", "comment", "rating", "created_at"})
        mine = self.call("GET", "users/me/reviews?page_size=1")
        self.assertEqual(mine["total"], 2)
        self.assertEqual(mine["items"], [saved])
        self.assertEqual(self.call("GET", "users/me/reviews", actor=6)["total"], 1)
        self.call("GET", "users/me/reviews", actor=None, status=401)
        self.call("GET", "products/1/reviews?page_size=101", actor=None, status=422)
        self.sql("UPDATE categories SET is_active=false")
        self.call("GET", "products/1/reviews", actor=None, status=404)
        self.assertEqual(self.call("GET", "users/me/reviews")["total"], 2)
