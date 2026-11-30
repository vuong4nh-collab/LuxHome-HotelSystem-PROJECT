-- Consolidate account roles to the 3 supported roles: Admin, Receptionist, Customer.
-- Safe to run on both legacy DBs (with Housekeeping/ChainAdmin/AreaManager/PropertyManager/Manager/Staff)
-- and already-migrated DBs.
USE hotel_management;

ALTER TABLE roles
    MODIFY COLUMN name ENUM(
        'Admin', 'Receptionist', 'Customer',
        'Manager', 'Staff', 'Housekeeping',
        'ChainAdmin', 'AreaManager', 'PropertyManager'
    ) NOT NULL;

INSERT INTO roles (name, description)
SELECT 'Admin', 'Quản trị viên hệ thống toàn quyền'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE name = 'Admin');

INSERT INTO roles (name, description)
SELECT 'Receptionist', 'Lễ tân, quản lý đặt phòng, check-in/out và vận hành quầy'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE name = 'Receptionist');

INSERT INTO roles (name, description)
SELECT 'Customer', 'Khách hàng sử dụng ứng dụng đặt phòng'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE name = 'Customer');

UPDATE users AS u
JOIN roles AS old_role ON old_role.id = u.role_id
JOIN roles AS target_role ON target_role.name = CASE old_role.name
    WHEN 'Manager'         THEN 'Admin'
    WHEN 'ChainAdmin'      THEN 'Admin'
    WHEN 'AreaManager'     THEN 'Admin'
    WHEN 'PropertyManager' THEN 'Admin'
    WHEN 'Staff'           THEN 'Receptionist'
    WHEN 'Housekeeping'    THEN 'Receptionist'
END
SET u.role_id = target_role.id
WHERE old_role.name IN ('Manager', 'ChainAdmin', 'AreaManager', 'PropertyManager', 'Staff', 'Housekeeping');

DELETE FROM roles
WHERE name NOT IN ('Admin', 'Receptionist', 'Customer');

ALTER TABLE roles
    MODIFY COLUMN name ENUM('Admin', 'Receptionist', 'Customer') NOT NULL;
