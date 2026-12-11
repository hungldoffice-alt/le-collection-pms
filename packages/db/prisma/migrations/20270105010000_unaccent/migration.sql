-- Tìm tên khách không dấu ("nguyen" ra "Nguyễn", "duc" ra "Đức"). unaccent là extension tin cậy (PG13+), chủ CSDL tự tạo được.
CREATE EXTENSION IF NOT EXISTS unaccent;
