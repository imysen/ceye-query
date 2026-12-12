import { nameIndex, revision } from '../dist/backend/src/utils/names.js';

// MySQL 5.7 does not accept ADD COLUMN IF NOT EXISTS. Only add missing columns.
export async function migrate(pool) {
  const [columns] = await pool.query(`SELECT TABLE_NAME AS tbl,COLUMN_NAME AS col,DATA_TYPE AS kind
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()`);
  const column = (t, c) => columns.find((row) => row.tbl === t && row.col === c);
  const additions = {
    persons: {
      name_pinyin: "VARCHAR(800) CHARACTER SET ascii NOT NULL DEFAULT ''",
      name_initials: "VARCHAR(120) CHARACTER SET ascii NOT NULL DEFAULT ''",
      revision: "CHAR(32) CHARACTER SET ascii NOT NULL DEFAULT ''",
      deleted_at: 'DATETIME DEFAULT NULL',
      deleted_by: 'VARCHAR(48) DEFAULT NULL',
    },
    app_users: { enabled: 'TINYINT NOT NULL DEFAULT 1', role_id: 'INT DEFAULT NULL' },
    app_sessions: {
      device_id: 'CHAR(32) CHARACTER SET ascii NULL UNIQUE',
      ip: "VARCHAR(45) NOT NULL DEFAULT ''",
      agent: "VARCHAR(240) NOT NULL DEFAULT ''",
      last_seen: 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP',
    },
  };
  for (const [table, fields] of Object.entries(additions)) {
    const changes = Object.entries(fields)
      .filter(([key]) => !column(table, key))
      .map(([key, spec]) => `ADD COLUMN ${key} ${spec}`);
    if (changes.length) await pool.query(`ALTER TABLE ${table} ${changes.join(', ')}`);
  }
  if (column('audit_events', 'action')?.kind === 'enum') {
    await pool.query('ALTER TABLE audit_events MODIFY action VARCHAR(20) NOT NULL');
  }
  await pool.query('DELETE FROM app_sessions WHERE device_id IS NULL');
  let last = 0;
  for (;;) {
    const [rows] = await pool.execute(
      "SELECT id,name FROM persons WHERE id>? AND revision='' ORDER BY id LIMIT 500",
      [last],
    );
    if (!rows.length) break;
    for (const row of rows) {
      await pool.execute(
        "UPDATE persons SET name_pinyin=?, name_initials=?, revision=? WHERE id=? AND revision=''",
        [...nameIndex(row.name), revision(), row.id],
      );
      last = row.id;
    }
  }
}
