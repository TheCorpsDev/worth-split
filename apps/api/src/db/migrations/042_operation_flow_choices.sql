-- Come il proprietario vuole contare un movimento in Andamento, quando non è ciò
-- che dice il segno: «questi soldi li avevo già», «è il rimborso di una spesa».
-- I movimenti non si riscrivono, quindi la scelta sta accanto; senza una riga
-- vale la regola di partenza.
CREATE TABLE operation_flow_choices (
  operation_id uuid PRIMARY KEY REFERENCES operations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  counts_as text NOT NULL CHECK (counts_as IN ('income','expense','none')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operation_flow_choices_user_idx ON operation_flow_choices(user_id);
