const MASCOT_URL = 'https://mubiserp.com/mascot-kalem.png'

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character])
}

export function createAnnouncementEmailHtml({ subject, message }) {
  const title = escapeHtml(subject)
  const body = escapeHtml(message).replace(/\r\n|\r|\n/g, '<br>')
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f2f5f9;font-family:Arial,Helvetica,sans-serif;color:#23344d;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f2f5f9;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;">
<tr><td style="background-color:#102844;padding:22px 30px;border-bottom:4px solid #e4ad39;">
<div style="font-size:20px;line-height:26px;font-weight:700;letter-spacing:0.5px;color:#ffffff;">MUBİS ERP</div>
<div style="font-size:12px;line-height:19px;color:#c8d5e4;">BİLGİLENDİRME</div>
</td></tr>
<tr><td style="padding:32px 30px 24px;">
<h1 style="margin:0 0 22px;font-size:22px;line-height:30px;font-weight:700;color:#102844;">${title}</h1>
<div style="font-size:16px;line-height:1.7;color:#23344d;overflow-wrap:break-word;">${body}</div>
</td></tr>
<tr><td style="padding:0 30px 24px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid #e2e8f0;"><tr>
<td style="padding-top:20px;font-size:12px;line-height:20px;color:#68788d;">MUBİS ERP<br>Güvenilir dijital ofis asistanınız</td>
<td align="right" style="padding-top:12px;"><img src="${MASCOT_URL}" alt="MUBİS maskotu" width="90" style="display:block;width:90px;height:auto;border:0;"></td>
</tr></table></td></tr></table></td></tr></table></body></html>`
}
