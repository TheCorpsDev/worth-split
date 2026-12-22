-- Opt-in e-mail for planned expenses that are about to fall due (off by default).
ALTER TABLE user_settings ADD COLUMN notify_planned_due boolean NOT NULL DEFAULT false;

-- Delivery state: which occurrence has already been mentioned in an e-mail, so a
-- due date is announced once. It is not user data and is left out of backups;
-- it disappears with the expense.
CREATE TABLE planned_expense_due_notices (
  planned_expense_id uuid NOT NULL REFERENCES planned_expenses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period date NOT NULL CHECK (period = date_trunc('month', period)::date),
  notified_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (planned_expense_id, period)
);
