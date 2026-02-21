import React, { useState } from 'react';
import { Input, Table, Button } from 'antd';
import axios from 'axios';

interface Person {
  id: number;
  name: string;
  id_card: string;
  gender: string;
  age: number;
  birth_date: string;
  address: string;
  additional: { key: string; value: string }[];
}

const Home = () => {
  const [keyword, setKeyword] = useState('');
  const [results, setResults] = useState<Person[]>([]);

  const handleSearch = async () => {
    try {
      const response = await axios.post('/api/search', { keyword });
      setResults(response.data);
    } catch (error) {
      console.error('搜索失败:', error);
    }
  };

  const columns = [
    { title: '姓名', dataIndex: 'name' },
    { title: '身份证', dataIndex: 'id_card' },
    { title: '性别', dataIndex: 'gender' },
    { title: '年龄', dataIndex: 'age' },
    { title: '出生日期', dataIndex: 'birth_date' },
  ];

  return (
    <div style={{ padding: '20px', maxWidth: '1000px', margin: '0 auto' }}>
      <div style={{ textAlign: 'center', marginBottom: '20px' }}>
        <img src="/logo.png" alt="Logo" style={{ height: '100px' }} />
        <h1>数据查询系统</h1>
      </div>
      <Input.Search
        placeholder="输入关键词（姓名、身份证等）"
        enterButton="搜索"
        size="large"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        onSearch={handleSearch}
        style={{ marginBottom: '20px' }}
      />
      <Table
        dataSource={results}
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
    </div>
  );
};

export default Home;
