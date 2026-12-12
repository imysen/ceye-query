import { Router } from 'express';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../utils/db.js';
import { ageSql } from '../utils/records.js';
import { requireRight } from './auth.js';

const localDay = 'DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)';
const eventDay = 'DATE(occurred_at + INTERVAL 8 HOUR)';
export function dashboard(pool: Pool) {
  const router = Router();
  router.get('/stats', requireRight('stats'), async (_req, res) => {
    const result = await transaction(pool, async (db) => {
      async function list(sql: string) {
        return (await db.query<RowDataPacket[]>(sql))[0];
      }
      const [summary] =
        await list(`SELECT COUNT(CASE WHEN deleted_at IS NULL THEN 1 END) AS total, COUNT(deleted_at) AS deleted,
        (SELECT COUNT(*) FROM record_changes WHERE before_json IS NULL AND action IN ('create','import') AND ${eventDay}=${localDay}) AS today,
        (SELECT COUNT(*) FROM audit_events WHERE action='search' AND ${eventDay}=${localDay}) AS searches FROM persons`);
      const genders = await list(`SELECT COALESCE(NULLIF(gender,''),'未填写') AS label, COUNT(*) AS count
        FROM persons WHERE deleted_at IS NULL GROUP BY label ORDER BY count DESC LIMIT 10`);
      const ages =
        await list(`SELECT CASE WHEN ${ageSql} IS NULL THEN '未填写' WHEN ${ageSql}<18 THEN '未满 18 岁'
        WHEN ${ageSql}<30 THEN '18–29 岁' WHEN ${ageSql}<45 THEN '30–44 岁' WHEN ${ageSql}<60 THEN '45–59 岁' ELSE '60 岁以上' END AS label,
        COUNT(*) AS count FROM persons p WHERE p.deleted_at IS NULL GROUP BY label ORDER BY MIN(${ageSql})`);
      const departments =
        await list(`SELECT x.key_value AS label,COUNT(DISTINCT p.id) AS count FROM additional_info x JOIN persons p ON p.id=x.person_id
        WHERE x.key_name='部门' AND p.deleted_at IS NULL GROUP BY x.key_value ORDER BY count DESC,label LIMIT 8`);
      const trend =
        await list(`SELECT ${eventDay} AS label,COUNT(*) AS count FROM audit_events WHERE action='search'
        AND occurred_at>=${localDay}-INTERVAL 6 DAY-INTERVAL 8 HOUR GROUP BY label ORDER BY label`);
      return { ...summary, genders, ages, departments, trend };
    });
    res.json(result);
  });
  return router;
}
