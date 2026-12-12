-- 在选定的 MySQL 8 数据库执行，不会清空旧表。推荐使用 pnpm db:init。
CREATE TABLE IF NOT EXISTS persons (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  id_card VARCHAR(20) NOT NULL,
  gender VARCHAR(10),
  age INT,
  birth_date DATE,
  address TEXT,
  UNIQUE KEY uq_person_idcard (id_card),
  KEY idx_person_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS additional_info (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  person_id INT NOT NULL,
  key_name VARCHAR(50) NOT NULL,
  key_value TEXT NOT NULL,
  CONSTRAINT fk_info_person FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_users (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(48) NOT NULL UNIQUE,
  password_hash VARCHAR(180) NOT NULL,
  role ENUM('admin','viewer') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_sessions (
  token_hash BINARY(32) PRIMARY KEY,
  user_id INT NOT NULL,
  expires_at DATETIME NOT NULL,
  KEY idx_expiry (expires_at),
  CONSTRAINT fk_session_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor VARCHAR(48) NOT NULL,
  action ENUM('login','logout','search','detail','import','password') NOT NULL,
  ip VARCHAR(45) NOT NULL,
  summary VARCHAR(255) NOT NULL,
  occurred_at DATETIME NOT NULL,
  KEY idx_event_action (action, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
