#!/usr/bin/env bash
# 校验 .env 能否被 docker compose 正确解析
# 用法：bash deploy/verify-env.sh [文件路径，默认 .env]
#
# 常见失败原因（都会让 docker compose 报 invalid environment variable）：
#   1. 分隔行忘了加 #       →  ========== 基础配置 ==========
#   2. 值里带了换行/空格引号  →  PUBLIC_URL=https://a.com extra
#   3. Windows 换行（CRLF）  →  行尾多出 \r
#   4. 全角等号/全角冒号     →  PORT＝3000

set -uo pipefail

F="${1:-.env}"

if [ ! -f "$F" ]; then
  echo "❌ 找不到文件：$F"
  echo "   先执行：cp .env.example .env"
  exit 1
fi

echo "校验文件：$F"
echo "----------------------------------------"

# 用 awk 逐行判断，输出有问题的行号和原因
RESULT=$(awk '
  { sub(/\r$/, ""); raw = $0 }

  # 空行 或 # 注释 或 ; 注释：跳过
  /^[[:space:]]*$/ { next }
  /^[[:space:]]*#/ { next }
  /^[[:space:]]*;/ { next }

  # 没有等号：多半是分隔行漏了 #
  index(raw, "=") == 0 {
    printf "%d|缺少 KEY=VALUE（是不是分隔行忘了加 #）：%s\n", NR, raw
    next
  }

  # 取等号左边的 key
  {
    key = raw
    sub(/=.*/, "", key)
    gsub(/^[[:space:]]+|[[:space:]]+$/, "", key)

    if (key == "") {
      printf "%d|等号左边是空的（分隔行没加 # 就是这样）：%s\n", NR, raw
      next
    }
    # key 只允许字母数字下划线，且不能以数字开头
    if (key !~ /^[A-Za-z_][A-Za-z0-9_]*$/) {
      printf "%d|变量名不合法（含全角字符或空格）：%s\n", NR, raw
      next
    }
    seen[key]++
    if (seen[key] > 1) {
      printf "%d|变量重复定义（后面的会覆盖前面的）：%s\n", NR, raw
    }
  }
' "$F")

# 单独检查 CRLF
if grep -qU $'\r' "$F" 2>/dev/null; then
  echo "⚠️  文件含 Windows 换行（CRLF），执行：sed -i 's/\\r$//' $F"
fi

if [ -z "$RESULT" ]; then
  echo "✅ 格式正确，docker compose 可以正常读取"
else
  echo "$RESULT" | while IFS='|' read -r ln msg; do
    echo "❌ 第 $ln 行：$msg"
  done
  echo "----------------------------------------"
  echo "共 $(echo "$RESULT" | wc -l | tr -d ' ') 处问题。"
  echo ""
  echo "最省事的修法（会丢掉你在 .env 里的改动，只保留下面 3 个值）："
  echo "  cp .env.example .env"
  echo "  sed -i \"s|^PUBLIC_URL=.*|PUBLIC_URL=https://你的域名|\" .env"
  echo "  sed -i \"s|^ALLOW_DEV_OTP=.*|ALLOW_DEV_OTP=false|\" .env"
  exit 1
fi

# 关键项体检（缺了会静默出错，不报错但功能不对）
echo "----------------------------------------"
for k in PUBLIC_URL ALLOW_DEV_OTP SMS_DRIVER PORT DATA_DIR; do
  v=$(grep -E "^[[:space:]]*$k=" "$F" | tail -1 | cut -d= -f2-)
  printf '%-16s %s\n' "$k" "${v:-（未设置，使用默认值）}"
done

if grep -qE '^[[:space:]]*ALLOW_DEV_OTP=true' "$F"; then
  echo ""
  echo "⚠️  ALLOW_DEV_OTP=true —— 任何人调接口都能拿到任意手机号的验证码，上线前改成 false"
fi
if grep -qE '^[[:space:]]*PUBLIC_URL=.*localhost' "$F"; then
  echo "⚠️  PUBLIC_URL 还是 localhost —— 扫码登录（二维码内容）会失效，改成 https://你的域名"
fi

exit 0
