package com.codex.waterdemo;

import java.util.Arrays;
import java.util.Objects;

public final class SmsExpenseAmountTest {
    private static final String PURCHASE = "您的借记卡账户6792，于5月8日网上支付支取人民币4.00元,交易后余额888.88【中国银行】";

    public static void main(String[] args) {
        SmsReminderRule single = new SmsReminderRule(Arrays.asList("95566"),
            Arrays.asList(Arrays.asList("支取", "6792")));
        expect("4.00", single.expenseAmount("95566", PURCHASE));
        expect(null, single.expenseAmount("95588", PURCHASE));
        expect(null, single.expenseAmount("95566", PURCHASE.replace("6792", "67928")));
        expect(null, single.expenseAmount("95566", "账户6792，消费人民币4.00元"));
        expect(null, single.expenseAmount("95566", "账户8821，支付支取人民币4.00元"));

        SmsReminderRule combined = new SmsReminderRule(Arrays.asList("95566", "95588"), Arrays.asList(
            Arrays.asList("支取", "6792"),
            Arrays.asList("消费", "8821")));
        expect("4.00", combined.expenseAmount("95588", PURCHASE));
        expect("26.80", combined.expenseAmount("95566", "账户8821，消费26.80元"));
        expect("26.80", combined.expenseAmount("95588", "账户8821，消费26.80元"));
        expect(null, combined.expenseAmount("95566", "账户6792，消费26.80元"));
        expect(null, combined.expenseAmount("95588", "账户8821，网上支付支取人民币26.80元"));
        expect(null, combined.expenseAmount("12395566", PURCHASE));
        expect(null, combined.expenseAmount("95588", "账户8821，消费退款到账人民币26.80元"));
        expect(null, combined.expenseAmount("95588", "账户8821，消费5元，实际扣款8元。"));
        expect(null, combined.expenseAmount("95566", "账户6792，网上支付支取人民币99.005元。"));
        expect(null, combined.expenseAmount("95566", "账户6792，网上支付支取人民币0.00元。"));
        expect("9.20", combined.expenseAmount("95566", "账户８８２１，消费９.２０元"));

        expect("1234.50", SmsExpenseAmount.parse("消费人民币1,234.50，余额8888.00元。"));
        expect("12.30", SmsExpenseAmount.parse("向商户支付成功(金额确认)人民币12.3元。"));
        expect("25.00", SmsExpenseAmount.parse("支出(快捷支付) 25元。"));
        expect("8.05", combined.expenseAmount("95588", "账户8821，消费金额：CNY 8.05，余额 300.00。"));
        expect("8.50", SmsExpenseAmount.parse("付款¥8.50，实际扣款8.50元。"));
        expect(null, SmsExpenseAmount.parse("消费23.19美元。"));
        expect(null, SmsExpenseAmount.parse("验证码123456，正在支付¥123.00，请勿泄露。"));
        expect(null, SmsExpenseAmount.parse("消费后账户余额72.00元。"));
        expect(null, SmsExpenseAmount.parse("支付人民币1,23.50元。"));
        System.out.println("PASS: sender OR, group OR, keyword AND, and RMB expense parsing");
    }

    private static void expect(String expected, String actual) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("Expected " + expected + " but got " + actual);
        }
    }
}
