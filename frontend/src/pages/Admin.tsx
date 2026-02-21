import React, { useState } from 'react';
import { Upload, Button, Table } from 'antd';
import axios from 'axios';

const Admin = () => {
  const [logs, setLogs] = useState<any[]>([]);

  const handleUpload = async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    try {
      await axios.post('/api/upload', formData);
      alert('上传成功！');
    } catch (error) {
      console.error('上传失败:', error);
    }
  };

  const fetchLogs = async () => {
    const response = await axios.get('/api/logs');
    setLogs(response.data);
  };

  return (
    <div style={{ padding: '20px' }}>
      <h1>后台管理</h1>
      <Upload
        beforeUpload={handleUpload}
        showUploadList={false}
      >
        <Button type="primary">上传Excel文件</Button>
      </Upload>
      <Button onClick={fetchLogs} style={{ marginLeft: '10px' }}>查看日志</Button>
      <Table
        dataSource={logs}
        columns={[
          { title: 'IP地址', dataIndex: 'ip' },
          { title: '搜索关键词', dataIndex: 'keyword' },
          { title: '时间', dataIndex: 'timestamp' },
        ]}
        rowKey="id"
        style={{ marginTop: '20px' }}
      />
    </div>
  );
};

export default Admin;
