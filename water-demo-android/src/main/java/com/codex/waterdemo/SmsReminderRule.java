package com.codex.waterdemo;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

final class SmsReminderRule {
    static final int MAX_SENDERS = 20;
    static final int MAX_GROUPS = 10;
    static final int MAX_KEYWORDS = 12;

    final List<String> senders;
    final List<List<String>> groups;

    SmsReminderRule(List<String> senders, List<List<String>> groups) {
        if (senders.isEmpty() || senders.size() > MAX_SENDERS || groups.isEmpty() || groups.size() > MAX_GROUPS) {
            throw new IllegalArgumentException("Invalid number of senders or groups");
        }

        Set<String> uniqueSenders = new LinkedHashSet<>();
        for (String sender : senders) {
            String number = normalize(sender).trim();
            if (!number.matches("\\+?[0-9]{2,20}")) throw new IllegalArgumentException("Invalid sender");
            uniqueSenders.add(number);
        }
        this.senders = Collections.unmodifiableList(new ArrayList<>(uniqueSenders));

        List<List<String>> preparedGroups = new ArrayList<>();
        for (List<String> group : groups) {
            if (group.isEmpty() || group.size() > MAX_KEYWORDS) throw new IllegalArgumentException("Invalid group");
            Set<String> uniqueTerms = new LinkedHashSet<>();
            for (String keyword : group) {
                String term = normalize(keyword).trim();
                if (term.isEmpty() || term.length() > 48) throw new IllegalArgumentException("Invalid keyword");
                uniqueTerms.add(term);
            }
            preparedGroups.add(Collections.unmodifiableList(new ArrayList<>(uniqueTerms)));
        }
        this.groups = Collections.unmodifiableList(preparedGroups);
    }

    boolean matchesSender(String sender) {
        return sender != null && senders.contains(normalize(sender).trim());
    }

    String expenseAmount(String sender, String body) {
        if (!matchesSender(sender) || body == null || body.length() > 8192) return null;
        String normalized = normalize(body);
        String searchable = normalized.toLowerCase(Locale.ROOT);
        for (List<String> group : groups) {
            if (group.stream().allMatch(term -> containsKeyword(searchable, term.toLowerCase(Locale.ROOT)))) {
                return SmsExpenseAmount.parse(normalized);
            }
        }
        return null;
    }

    private static boolean containsKeyword(String body, String keyword) {
        if (!keyword.matches("[0-9]+")) return body.contains(keyword);
        int position = body.indexOf(keyword);
        while (position >= 0) {
            int end = position + keyword.length();
            if ((position == 0 || !Character.isDigit(body.charAt(position - 1)))
                    && (end == body.length() || !Character.isDigit(body.charAt(end)))) return true;
            position = body.indexOf(keyword, end);
        }
        return false;
    }

    private static String normalize(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFKC);
    }
}
