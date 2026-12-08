import crypto from 'node:crypto'
import { config } from './config.js'

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest()
const sha256hex = (data) => crypto.createHash('sha256').update(data).digest('hex')

/**
 * 发送短信验证码。
 * 驱动由 SMS_DRIVER 决定：console / webhook / tencent
 * @returns {Promise<{ delivered: boolean, driver: string }>}
 */
export async function sendOtp(phone, code, purpose) {
  const driver = config.sms.driver

  if (driver === 'console') {
    // 测试模式：验证码只出现在服务器日志里
    console.log(`\n[短信验证码] 手机号 ${phone}（${purpose}）→ ${code}，5 分钟内有效\n`)
    return { delivered: false, driver }
  }

  if (driver === 'webhook') {
    if (!config.sms.webhookUrl) throw new Error('SMS_WEBHOOK_URL 未配置')
    const res = await fetch(config.sms.webhookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(config.sms.webhookToken ? { authorization: `Bearer ${config.sms.webhookToken}` } : {}),
      },
      body: JSON.stringify({ phone, code, purpose, ttlSeconds: 300 }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`短信网关返回 ${res.status}`)
    return { delivered: true, driver }
  }

  if (driver === 'tencent') {
    await sendViaTencent(phone, code)
    return { delivered: true, driver }
  }

  throw new Error(`未知的短信驱动：${driver}`)
}

async function sendViaTencent(phone, code) {
  const { secretId, secretKey, sdkAppId, signName, templateId, region } = config.sms.tencent
  if (!secretId || !secretKey || !sdkAppId || !signName || !templateId) {
    throw new Error('腾讯云短信参数不完整（SECRET_ID / SECRET_KEY / SDK_APP_ID / SIGN_NAME / TEMPLATE_ID）')
  }

  const host = 'sms.tencentcloudapi.com'
  const service = 'sms'
  const action = 'SendSms'
  const version = '2021-01-11'
  const payload = JSON.stringify({
    PhoneNumberSet: [`+86${phone}`],
    SmsSdkAppId: sdkAppId,
    SignName: signName,
    TemplateId: templateId,
    TemplateParamSet: [code, '5'],
  })

  const timestamp = Math.floor(Date.now() / 1000)
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)

  const canonicalHeaders =
    'content-type:application/json; charset=utf-8\n' +
    `host:${host}\n` +
    `x-tc-action:${action.toLowerCase()}\n`
  const signedHeaders = 'content-type;host;x-tc-action'
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256hex(payload),
  ].join('\n')

  const credentialScope = `${date}/${service}/tc3_request`
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256hex(canonicalRequest),
  ].join('\n')

  const secretDate = hmac(`TC3${secretKey}`, date)
  const secretService = hmac(secretDate, service)
  const secretSigning = hmac(secretService, 'tc3_request')
  const signature = crypto
    .createHmac('sha256', secretSigning)
    .update(stringToSign)
    .digest('hex')

  const authorization =
    `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`

  const res = await fetch(`https://${host}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json; charset=utf-8',
      host,
      'x-tc-action': action,
      authorization,
      'x-tc-timestamp': String(timestamp),
      'x-tc-version': version,
      'x-tc-region': region,
    },
    body: payload,
    signal: AbortSignal.timeout(10_000),
  })

  const data = await res.json().catch(() => ({}))
  const status = data?.Response?.StatusSet?.[0]?.Code
  if (!res.ok || (status && status !== 'Ok')) {
    const message = data?.Response?.Error?.Message || `腾讯云短信错误：${status || res.status}`
    throw new Error(message)
  }
}
