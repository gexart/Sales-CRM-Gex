-- A deleted user can no longer sign in and is gone from the user lists; the row stays so old records keep the name.
ALTER TABLE users ADD COLUMN deleted_at TEXT;
