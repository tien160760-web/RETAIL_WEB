import unittest

from pydantic import ValidationError

from app.core.security import hash_password, verify_password
from app.schemas.auth_schema import LoginRequest, RegisterRequest


class AuthPasswordValidationTests(unittest.TestCase):
    """Kiểm tra giới hạn mật khẩu khi đăng ký và đăng nhập."""

    def test_login_accepts_71_bytes(self):
        password = "a" * 71
        request = LoginRequest(username="test-user", password=password)

        self.assertEqual(request.password, password)

    def test_login_accepts_72_bytes(self):
        password = "a" * 72
        request = LoginRequest(username="test-user", password=password)

        self.assertEqual(request.password, password)

    def test_login_rejects_73_bytes(self):
        with self.assertRaises(ValidationError):
            LoginRequest(username="test-user", password="a" * 73)

    def test_login_accepts_vietnamese_72_bytes(self):
        password = "á" * 36
        request = LoginRequest(username="test-user", password=password)

        self.assertEqual(request.password, password)

    def test_login_rejects_vietnamese_over_72_bytes(self):
        with self.assertRaises(ValidationError):
            LoginRequest(username="test-user", password="á" * 37)

    def test_login_rejects_emoji_over_72_bytes(self):
        with self.assertRaises(ValidationError):
            LoginRequest(username="test-user", password="😀" * 19)

    def test_register_accepts_valid_password(self):
        request = RegisterRequest(
            username="test-user",
            email="test@example.com",
            password="ValidPassword123",
            full_name="Test User",
        )

        self.assertEqual(request.password, "ValidPassword123")

    def test_register_rejects_short_password(self):
        with self.assertRaises(ValidationError):
            RegisterRequest(
                username="test-user",
                email="test@example.com",
                password="1234567",
                full_name="Test User",
            )

    def test_register_rejects_73_bytes(self):
        with self.assertRaises(ValidationError):
            RegisterRequest(
                username="test-user",
                email="test@example.com",
                password="a" * 73,
                full_name="Test User",
            )


class PasswordSecurityTests(unittest.TestCase):
    """Kiểm tra trực tiếp hàm xác thực mật khẩu."""

    def test_verify_correct_password(self):
        password = "ValidPassword123"
        hashed = hash_password(password)

        self.assertTrue(verify_password(password, hashed))

    def test_verify_incorrect_password(self):
        hashed = hash_password("ValidPassword123")

        self.assertFalse(verify_password("WrongPassword", hashed))

    def test_verify_accepts_72_bytes(self):
        password = "a" * 72
        hashed = hash_password(password)

        self.assertTrue(verify_password(password, hashed))

    def test_verify_rejects_73_bytes(self):
        hashed = hash_password("a" * 72)

        self.assertFalse(verify_password("a" * 73, hashed))


if __name__ == "__main__":
    unittest.main()
