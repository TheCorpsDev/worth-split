-- Logo dei titoli, scaricato una volta sola con l'ISIN e uguale per tutti gli
-- account: non è un dato dell'utente, quindi resta fuori dai backup come i prezzi.
-- Ce n'è uno per tema: chiaro su sfondo scuro e viceversa.
-- svg nullo = la fonte non ha il logo; checked_at dice quando richiederlo.
CREATE TABLE instrument_logos (
  isin text NOT NULL,
  theme text NOT NULL CHECK (theme IN ('dark', 'light')),
  svg text CHECK (octet_length(svg) BETWEEN 1 AND 65536),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (isin, theme)
);
