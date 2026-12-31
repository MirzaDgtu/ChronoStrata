CREATE TABLE origins (
 id text PRIMARY KEY,
 city text NOT NULL,
 address text,
 timezone text NOT NULL,
 active boolean NOT NULL DEFAULT false
);
