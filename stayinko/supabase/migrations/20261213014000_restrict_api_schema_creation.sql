-- Older databases may retain CREATE grants on the API schema.
-- Keep existing USAGE and object-level grants for the app.
revoke create on schema public from public, anon, authenticated;
