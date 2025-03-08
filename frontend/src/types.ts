// 定义人员信息类型
export interface Person {
    id: number;
    name: string;
    id_card: string;
    gender: string;
    age: number;
    birth_date: string;
    address: string;
    additional?: { key: string; value: string }[];
  }

  // 定义日志类型
  export interface Log {
    id: number;
    ip: string;
    keyword: string;
    timestamp: string;
  }
