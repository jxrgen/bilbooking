-- Husstande for bilbooking
-- Tilføjer en valgfri husstands-mærkat på medlemmer. Medlemmer med samme
-- (ikke-tomme) husstand afregnes og faktureres samlet. Tom = egen husstand.
-- Køres på serverens PostgreSQL (databasen bilbooking). Supabase bruges ikke.

ALTER TABLE members ADD COLUMN IF NOT EXISTS husstand TEXT;

-- Hjælpe-indeks til gruppering (valgfrit, men billigt)
CREATE INDEX IF NOT EXISTS members_husstand_idx ON members (husstand);
