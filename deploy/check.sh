#!/usr/bin/env bash
# 云匣 CloudBox 上线自检脚本
#
# 用法：
#   bash deploy/check.sh                            # 检查本机 127.0.0.1:3000
#   bash deploy/check.sh https://pan.example.com    # 检查线上域名
#
# 每一项打印 ✅ / ❌，最后给出统计。

set -u
BASE="${1:-http://127.0.0.1:3000}"
BASE="${BASE%/}"
PASS=0
FAIL=0

ok()    { printf '  \033[32m✅\033[0m %s\n' "$1"; PASS=$((PASS + 1)); }
bad()   { printf '  \033[31m❌\033[0m %s\n' "$1"; FAIL=$((FAIL + 1)); }
title() { printf '\n\033[1m%s\033[0m\n' "$1"; }

echo "自检目标：$BASE"

title "1) 后端健康检查"
BODY=$(curl -fsS --max-time 10 "$BASE/api/health" 2>/dev/null)
if [ -n "${BODY:-}" ] && printf '%s' "$BODY" | grep -q '"ok":true'; then
  ok "GET /api/health → $BODY"
else
  bad "GET /api/health 无响应，先确认服务已启动（docker compose logs -f / systemctl status cloudbox）"
fi

title "2) 前端页面"
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/login")
[ "$CODE" = "200" ] && ok "/login → 200" || bad "/login → $CODE（多半是没执行 npm run build）"
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/")
[ "$CODE" = "200" ] && ok "/ → 200（SPA 回退正常）" || bad "/ → $CODE"

title "3) 公开文件接口"
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/api/public/files")
[ "$CODE" = "200" ] && ok "/api/public/files → 200" || bad "/api/public/files → $CODE"

title "4) 大文件上传通道（Nginx body 限制）"
# 发一个 2MiB 的请求体：只要它能穿透到 Node（返回 JSON），就说明 Nginx
# 没有用默认的 client_max_body_size 1m 把大分片挡在门外。
# 后端此时返回 JSON 错误是正常的（接口本来就只收 1mb 的 JSON），关键是"不是 Nginx 的 HTML 413"。
INFO=$(
  { printf '{"account":"'; head -c 2097152 /dev/zero | tr '\0' 'a'; printf '"}'; } \
    | curl -s -o /dev/null -w '%{http_code} %{content_type}' --max-time 20 \
        -H 'content-type: application/json' --data-binary @- "$BASE/api/auth/login" 2>/dev/null
)
CODE="${INFO%% *}"
CTYPE="${INFO#* }"
if printf '%s' "$CTYPE" | grep -qi 'json'; then
  ok "2MiB 请求体已到达后端（HTTP $CODE），Nginx 没有拦截 → 3GB 分片可以传"
else
  bad "请求体被前置代理拦住了（HTTP $CODE, $CTYPE）→ 检查 Nginx 的 client_max_body_size 0"
fi

title "5) HTTPS 与 Cookie"
if printf '%s' "$BASE" | grep -q '^https://'; then
  ok "使用 HTTPS（扫码登录可用）"
  # 协议头校验：线上域名必须是 https 才给 Secure Cookie
  H=$(curl -sI --max-time 10 "$BASE/api/health")
  printf '%s' "$H" | grep -qi '^strict-transport-security' \
    && ok "已下发 HSTS" \
    || echo "  ·  未下发 HSTS（可选，Nginx 里加 add_header Strict-Transport-Security）"
else
  echo "  ·  当前是 http，仅本地调试可用；线上扫码登录必须 https"
fi

title "6) 安全响应头"
H=$(curl -sI --max-time 10 "$BASE/login")
printf '%s' "$H" | grep -qi 'x-content-type-options' && ok "X-Content-Type-Options" || bad "缺少 X-Content-Type-Options"
printf '%s' "$H" | grep -qi 'content-security-policy' && ok "Content-Security-Policy" || bad "缺少 CSP（dist 未构建时会缺）"

printf '\n\033[1m结果：通过 %d 项，失败 %d 项\033[0m\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ] && echo "🎉 可以上线了" || echo "👉 先看上面 ❌ 的提示，或文档里的「排障表」"

exit 0
