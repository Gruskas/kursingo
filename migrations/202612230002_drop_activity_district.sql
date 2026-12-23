-- Districts are no longer part of the activity offer; location is city + address.
ALTER TABLE activities DROP COLUMN IF EXISTS district;
