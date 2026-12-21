const express = require('express');
const router = express.Router();
const dueText = formatDueDate(loan.due_date);
const db = require('../config/db');
const { reply, replyText } = require('../config/line');
const { verifySignature } = require('../middlewares/auth');
const { getCache, setCache } = require('../services/cache');

const { serviceMenuFlex } = require('../messages/serviceMenu');
const { liffLinkFlex }    = require('../messages/liffLink');
const { userInfoFlex }    = require('../messages/userInfo');

router.post('/webhook', verifySignature, async (req, res) => {
  res.status(200).send('OK'); // ตอบ 200 ก่อนเสมอ กัน LINE retry

  const events = req.body.events;
  if (!events || events.length === 0) return;

  for (const event of events) {
    try {
      await handleEvent(event);
    } catch (err) {
      console.error('Webhook error:', err.message);
    }
  }
});

async function handleEvent(event) {
  const lineUserId = event.source.userId;

  // ผู้ใช้เพิ่มเพื่อน
  if (event.type === 'follow') {
    await replyText(
      event.replyToken,
      'ยินดีต้อนรับครับ 🙏\nพิมพ์ "เชื่อมบัญชี" เพื่อผูกบัญชีสหกรณ์กับ LINE'
    );
    return;
  }

  // ผู้ใช้ส่งข้อความ
  if (event.type === 'message' && event.message.type === 'text') {
    const text = event.message.text.trim();

    switch (text) {
      case 'เมนู':
        await reply(event.replyToken, [serviceMenuFlex()]);
        break;

      case 'เชื่อมบัญชี':
        await reply(event.replyToken, [liffLinkFlex()]);
        break;

      case 'ข้อมูลของฉัน':
      case 'บัตรสมาชิก':
        await sendUserInfo(event.replyToken, lineUserId);
        break;

      default:
        await replyText(event.replyToken, 'พิมพ์ "เมนู" เพื่อดูบริการของสหกรณ์ครับ');
    }
  }
}
// คำนวณวันครบกำหนดครั้งถัดไปจาก payment_day (วันที่ของเดือน เช่น 25)
function getNextDueDate(paymentDay) {
  // ไม่มี payment_day → คืน null ให้หน้าจอแสดง '-' แทนวันที่ผิดๆ
  if (!paymentDay) return null;

  // วันนี้ (ตัดเวลาออก เทียบเฉพาะวัน)
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // ลองเดือนนี้ก่อน (i = 0) ถ้าเลยกำหนดแล้วค่อยลองเดือนหน้า (i = 1)
  for (let i = 0; i < 2; i++) {
    const year = today.getFullYear();
    const month = today.getMonth() + i; // JS เลื่อนข้ามปีให้เองถ้าเกิน 11
    // จำนวนวันของเดือนนั้น กันกรณี payment_day = 31 ในเดือนที่ไม่มีวันที่ 31
    const lastDay = new Date(year, month + 1, 0).getDate();
    // สร้างวันครบกำหนดของเดือนนั้น
    const due = new Date(year, month, Math.min(paymentDay, lastDay));
    // ยังไม่เลยกำหนด (วันนี้หรืออนาคต) → ใช้วันนี้
    if (due >= today) return due;
  }
  return null;
}
// ดึงข้อมูลสมาชิก + เงินฝาก + เงินกู้ (ใช้ cache ก่อน ถ้าไม่มีค่อย query)
async function sendUserInfo(replyToken, lineUserId) {
  let data = getCache(lineUserId);

  if (data) {
    console.log('ใช้ข้อมูลจาก cache');
  } else {
    console.log('ดึงข้อมูลจาก database');

    const [userRows] = await db.query(
      'SELECT * FROM users WHERE line_user_id = ?',
      [lineUserId]
    );

    if (userRows.length === 0) {
      await replyText(
        replyToken,
        'ยังไม่ได้เชื่อมบัญชีครับ\nพิมพ์ "เชื่อมบัญชี" เพื่อผูกบัญชีสหกรณ์ก่อน'
      );
      return;
    }

    const user = userRows[0];

    // ดึงเงินฝากและเงินกู้พร้อมกัน
    const [savingRows] = await db.query(
      'SELECT * FROM savings WHERE member_id = ? LIMIT 1',
      [user.member_id]
    );
    const [loanRows] = await db.query(
      'SELECT * FROM loans WHERE member_id = ? LIMIT 1',
      [user.member_id]
    );

    data = {
     user,
      saving: savingRows[0] || null,
     // ใส่ due_date ที่คำนวณจาก payment_day ลงในข้อมูลเงินกู้
      loan: loanRows[0]
    ? { ...loanRows[0], due_date: getNextDueDate(loanRows[0].payment_day) }
    : null,
            };
    setCache(lineUserId, data);
  }
  due_date: getNextDueDate(loanRows[0].payment_day)

  await reply(replyToken, [userInfoFlex(data.user, data.saving, data.loan)]);
}

module.exports = router;