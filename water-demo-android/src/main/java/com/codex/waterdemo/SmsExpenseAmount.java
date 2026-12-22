package com.codex.waterdemo;

import java.math.BigDecimal;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class SmsExpenseAmount {
    private static final Pattern NOT_EXPENSE = Pattern.compile(
        "验证码|动态码|校验码|退款|退回|交易失败|支付失败|扣款失败|未成功|未扣款|撤销|冲正"
        + "|还款提醒|还款成功|转账|转出|转入|取现|收入|到账|待支付|待付款|待扣款|请支付|请付款|预计|将于|将扣款|优惠券");
    private static final String AMOUNT = "(?:[0-9]{1,3}(?:,[0-9]{3}){1,2}|[0-9]{1,8})(?:\\.[0-9]{1,2})?";
    private static final Pattern EXPENSE = Pattern.compile(
        "(?:消费|支付(?:支取)?|支取|付款|扣款|支出)(?:成功)?\\s*"
        + "(?:\\([^()\\r\\n]{1,16}\\)\\s*)?(?:交易)?(?:金额)?\\s*(?:为|:)?\\s*"
        + "(?:(?:人民币|CNY|RMB|¥)\\s*(" + AMOUNT + ")(?![0-9.]|,[0-9])|(" + AMOUNT + ")\\s*元)",
        Pattern.CASE_INSENSITIVE);
    private static final BigDecimal LIMIT = new BigDecimal("100000000");

    private SmsExpenseAmount() {}

    static String parse(String body) {
        if (NOT_EXPENSE.matcher(body).find()) return null;
        Matcher matches = EXPENSE.matcher(body);
        BigDecimal amount = null;
        while (matches.find()) {
            String value = matches.group(1) != null ? matches.group(1) : matches.group(2);
            BigDecimal candidate = new BigDecimal(value.replace(",", ""));
            if (candidate.signum() == 0 || candidate.compareTo(LIMIT) >= 0) return null;
            if (amount != null && amount.compareTo(candidate) != 0) return null;
            amount = candidate;
        }
        return amount == null ? null : amount.setScale(2).toPlainString();
    }
}
