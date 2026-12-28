-- The Blood identity API keeps its own database with the same schema as
-- `users`, so both implementations can run side by side without sharing rows.
CREATE DATABASE users_blood;
