import React, { useState } from 'react';
import { Input, Button, message } from 'antd';
import axios from 'axios';

const AuthForm = ({ onSuccess }: { onSuccess: () => void }) => {
  const [code, setCode] = useState('');

  const handleSubmit = async () => {
    try {
      const response = await axios.post('/api/auth/login', { code });
      localStorage.setItem('token', response.data.token);
      onSuccess();
    } catch (error) {
      message.error('认证码错误');
    }
  };

  return (
    <div style={{ maxWidth: '400px', margin: '0 auto', padding: '20px' }}>
      <Input
        placeholder="输入认证码"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        style={{ marginBottom: '10px' }}
      />
      <Button type="primary" onClick={handleSubmit} block>
        进入系统
      </Button>
    </div>
  );
};

export default AuthForm;
