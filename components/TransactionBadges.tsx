import React from 'react';
import { Text, View } from 'react-native';
import { Clock3 } from 'lucide-react-native';
import { Transaction } from '../types/transaction';

interface TransactionBadgesProps {
    tx: Pick<Transaction, 'exclude_from_balance' | 'exclude_from_budget' | 'budget_amount' | 'amount' | 'is_planned' | 'auto_delete_date' | 'date'>;
}

/**
 * 取引のステータスバッジ（残高除外、予算除外、予算額指定、先入れ）を表示するコンポーネント
 */
export function TransactionBadges({ tx }: TransactionBadgesProps) {
    const hasBudgetAmount =
        !tx.exclude_from_budget &&
        tx.budget_amount !== null &&
        tx.budget_amount !== undefined &&
        tx.budget_amount !== Math.abs(tx.amount);

    if (!tx.exclude_from_balance && !tx.exclude_from_budget && !hasBudgetAmount && !tx.is_planned) {
        return null;
    }

    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
            {tx.exclude_from_balance ? (
                <View className="px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950">
                    <Text className="text-[9px] font-bold text-rose-700 dark:text-rose-300">
                        残高除外
                    </Text>
                </View>
            ) : null}
            {tx.exclude_from_budget ? (
                <View className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950">
                    <Text className="text-[9px] font-bold text-amber-700 dark:text-amber-300">
                        予算除外
                    </Text>
                </View>
            ) : hasBudgetAmount ? (
                <View className="px-1.5 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950">
                    <Text className="text-[9px] font-bold text-sky-700 dark:text-sky-300">
                        予算: ¥{tx.budget_amount!.toLocaleString()}
                    </Text>
                </View>
            ) : null}
            {tx.is_planned ? (
                <View className="px-1.5 py-0.5 rounded-md bg-purple-100 dark:bg-purple-950 flex-row items-center">
                    <Clock3 size={10} color="#a855f7" style={{ marginRight: 2 }} />
                    <Text className="text-[9px] font-bold text-purple-700 dark:text-purple-300">
                        先入れ{tx.auto_delete_date && tx.auto_delete_date !== tx.date.slice(0, 10) ? ` (${tx.auto_delete_date.slice(5).replace('-', '/')})` : ''}
                    </Text>
                </View>
            ) : null}
        </View>
    );
}
