import xlsx from 'xlsx';
import pool from './db';

interface ExcelRow {
  [key: string]: any;
}

export const parseExcelToDB = async (filePath: string) => {
  const workbook = xlsx.readFile(filePath);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows: ExcelRow[] = xlsx.utils.sheet_to_json(sheet);

  const columnMappings: Record<string, string> = {
    '姓名': 'name',
    '身份证': 'id_card',
    '性别': 'gender',
    '年龄': 'age',
    '出生日期': 'birth_date',
    '住址': 'address'
  };

  for (const row of rows) {
    // 插入主表
    const [result] = await pool.execute(
      `INSERT INTO persons (name, id_card, gender, age, birth_date, address)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        row[columnMappings['姓名']] || '',
        row[columnMappings['身份证']] || '',
        row[columnMappings['性别']] || '',
        row[columnMappings['年龄']] || calculateAge(row[columnMappings['出生日期']]),
        row[columnMappings['出生日期']] || null,
        row[columnMappings['住址']] || ''
      ]
    );

    // 插入附加项
    const personId = (result as any).insertId;
    for (const [key, value] of Object.entries(row)) {
      if (!Object.values(columnMappings).includes(key) && value) {
        await pool.execute(
          `INSERT INTO additional_info (person_id, key_name, key_value)
           VALUES (?, ?, ?)`,
          [personId, key, value]
        );
      }
    }
  }
};

const calculateAge = (birthDate: string): number | null => {
  if (!birthDate) return null;
  const today = new Date();
  const birth = new Date(birthDate);
  return today.getFullYear() - birth.getFullYear();
};
