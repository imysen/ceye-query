import React from 'react';
import AuthForm from '../components/AuthForm';
import { useNavigate } from 'react-router-dom';

const Login = () => {
  const navigate = useNavigate();
  return (
    <div style={{ textAlign: 'center', padding: '20px' }}>
      <img src="/logo.png" alt="Logo" style={{ height: '100px' }} />
      <h1>数据查询系统登录</h1>
      <AuthForm onSuccess={() => navigate('/')} />
    </div>
  );
};

export default Login;
