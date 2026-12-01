// Deliberately vulnerable sample snippet for DataCouch Lab testing.
// Contains: hardcoded secret, SQL injection, and unsafe eval() usage.

const DB_ADMIN_PASSWORD = "SuperSecretProdPassword123!";

export function getUserByEmail(db, userEmail) {
  const query = "SELECT * FROM users WHERE email = '" + userEmail + "'";
  return db.query(query);
}

export function runDynamicFilter(userFilterExpression) {
  return eval(userFilterExpression);
}
