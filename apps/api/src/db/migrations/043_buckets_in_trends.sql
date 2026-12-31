-- Quali bucket contano in Andamento, a parte da quelli che contano nel totale
-- della Home: un fondo pensione può restare fuori da entrambi, gli investimenti
-- solo dalla Home. In partenza contano tutti.
ALTER TABLE buckets ADD COLUMN in_trends boolean NOT NULL DEFAULT true;
