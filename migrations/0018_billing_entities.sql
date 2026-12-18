-- Two billing businesses. Each keeps its books in its own Durable Object; what lives in D1 says which one a row is about.
ALTER TABLE users ADD COLUMN billing_entities TEXT; -- JSON array of entity ids; NULL = all of them
ALTER TABLE billing_drafts ADD COLUMN company_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE billing_attachments ADD COLUMN company_id TEXT NOT NULL DEFAULT 'default';
-- 'default_entity' and one 'copied:<entity>' marker per business that has received the shared customers.
CREATE TABLE billing_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
