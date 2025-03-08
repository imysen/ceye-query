import React from 'react';
import { Table } from 'antd';
import { Person } from '../types';

interface SearchResultProps {
  data: Person[];
}

const SearchResult: React.FC<SearchResultProps> = ({ data }) => {
  const columns = [
    { title: '姓名', dataIndex: 'name' },
    { title: '身份证', dataIndex: 'id_card' },
    { title: '性别', dataIndex: 'gender' },
    { title: '年龄', dataIndex: 'age' },
    { title: '出生日期', dataIndex: 'birth_date' },
  ];

  return (
    <Table
      dataSource={data}
      columns={columns}
      expandable={{
        expandedRowRender: (record) => (
          <div>
            <p><strong>住址:</strong> {record.address}</p>
            {record.additional?.map((item) => (
              <p key={item.key}><strong>{item.key}:</strong> {item.value}</p>
            ))}
          </div>
        ),
      }}
      rowKey="id"
    />
  );
};

export default SearchResult;
