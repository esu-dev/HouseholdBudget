import { Stack, useRouter } from 'expo-router';
import { Calendar, Check, ChevronLeft, ChevronRight, Lightbulb, Repeat, Save, Settings, Target, TrendingDown, TrendingUp } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { CATEGORY_ICONS } from '../../constants/categories';
import { useAppColorScheme } from '../../hooks/useAppColorScheme';
import { databaseService } from '../../services/database';
import { useTransactionStore } from '../../store/useTransactionStore';

export default function BudgetSettingsScreen() {
    const router = useRouter();
    const colorScheme = useAppColorScheme();
    const isDark = colorScheme === 'dark';
    const {
        majorCategories,
        budgets,
        fetchBudgets,
        upsertBudget,
        isLoading,
        fetchData,
        fetchStatistics,
        averageMonthlyIncome,
        averageMonthlyExpense,
        averageMonthlyExpensesByCategory,
        maxMonthlyExpensesByCategory,
        expectedMonthlyIncome,
        updateExpectedMonthlyIncome,
        savingsGoal,
        updateSavingsGoal,
        incomeCategoryIdsForAverage,
        updateIncomeCategoriesForAverage,
        transactions,
        fixedExpenses,
        fetchFixedExpenses
    } = useTransactionStore();

    const [selectedDate, setSelectedDate] = useState(new Date());
    const [localBudgets, setLocalBudgets] = useState<Record<string, string>>({});
    const [localExpectedMonthlyIncome, setLocalExpectedMonthlyIncome] = useState('');
    const [localSavingsGoal, setLocalSavingsGoal] = useState('');
    const [showIncomeSettings, setShowIncomeSettings] = useState(false);
    const [lastMonthBudgets, setLastMonthBudgets] = useState<Record<string, number>>({});

    const colors = {
        background: isDark ? '#0f172a' : '#f8fafc',
        card: isDark ? '#1e293b' : 'white',
        text: isDark ? '#f1f5f9' : '#0f172a',
        textMuted: isDark ? '#94a3b8' : '#64748b',
        border: isDark ? '#334155' : '#e2e8f0',
        indigo: '#6366f1',
        indigoSub: isDark ? '#312e81' : '#eef2ff',
        inputBg: isDark ? '#0f172a' : '#f1f5f9',
        amber: '#f59e0b',
        amberSub: isDark ? '#451a03' : '#fff7ed',
        green: '#10b981',
        greenSub: isDark ? '#064e3b' : '#ecfdf5',
    };

    const monthStr = useMemo(() => {
        const year = selectedDate.getFullYear();
        const month = String(selectedDate.getMonth() + 1).padStart(2, '0');
        return `${year}-${month}`;
    }, [selectedDate]);

    useEffect(() => {
        fetchData(monthStr + '-01');
        fetchFixedExpenses();
    }, []);

    useEffect(() => {
        fetchBudgets(monthStr);
        fetchStatistics(monthStr + '-01');
    }, [monthStr]);

    const lastMonthDate = useMemo(() => {
        return new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1);
    }, [selectedDate]);

    useEffect(() => {
        const fetchLastMonthBudgets = async () => {
            const lastMonthYear = lastMonthDate.getFullYear();
            const lastMonthMonth = String(lastMonthDate.getMonth() + 1).padStart(2, '0');
            const lastMonthStr = `${lastMonthYear}-${lastMonthMonth}`;
            try {
                const dbBudgets = await databaseService.getBudgetsByMonth(lastMonthStr);
                const budgetMap: Record<string, number> = {};
                dbBudgets.forEach(b => {
                    budgetMap[b.category_id] = b.amount;
                });
                setLastMonthBudgets(budgetMap);
            } catch (e) {
                console.error('Failed to fetch last month budgets:', e);
            }
        };
        fetchLastMonthBudgets();
    }, [lastMonthDate]);

    // 先月の実績収支集計（収入、支出、収支差額）
    const lastMonthTotals = useMemo(() => {
        const targetYear = lastMonthDate.getFullYear();
        const targetMonth = lastMonthDate.getMonth();

        let income = 0;
        let expense = 0;

        transactions.forEach(t => {
            if (t.category_id === 'transfer' || t.category_id === 'adjustment') return;
            if (t.exclude_from_balance) return;

            const d = new Date(t.date);
            if (d.getFullYear() === targetYear && d.getMonth() === targetMonth) {
                if (t.amount > 0) {
                    income += t.amount;
                } else {
                    expense += Math.abs(t.amount);
                }
            }
        });

        return {
            year: targetYear,
            month: targetMonth + 1,
            income,
            expense,
            balance: income - expense,
        };
    }, [transactions, lastMonthDate]);

    const lastMonthTotalBudget = useMemo(() => {
        return Object.values(lastMonthBudgets).reduce((sum, val) => sum + val, 0);
    }, [lastMonthBudgets]);

    // 固定支出の集計
    const activeFixedExpenses = useMemo(() => {
        return fixedExpenses.filter(e => e.is_active);
    }, [fixedExpenses]);

    const totalFixedExpenses = useMemo(() => {
        return activeFixedExpenses.reduce((sum, e) => sum + e.amount, 0);
    }, [activeFixedExpenses]);

    const fixedExpensesByCategory = useMemo(() => {
        const map: Record<string, number> = {};
        activeFixedExpenses.forEach(e => {
            const major = majorCategories.find(maj => maj.subCategories.some(sub => sub.id === e.category_id));
            if (major) {
                map[major.id] = (map[major.id] || 0) + e.amount;
            }
        });
        return map;
    }, [activeFixedExpenses, majorCategories]);

    const expenseCategories = useMemo(() => {
        return majorCategories.filter(cat => cat.type === 'expense');
    }, [majorCategories]);

    const incomeCategories = useMemo(() => {
        return majorCategories.filter(cat => cat.type === 'income');
    }, [majorCategories]);

    const lastMonthUsageByCategory = useMemo(() => {
        const usage: Record<string, number> = {};

        // Filter last month transactions that are expenses and not transfer/adjustment/excluded
        const lastMonthExpenses = transactions.filter(t => {
            if (t.amount >= 0) return false;
            if (t.category_id === 'transfer' || t.category_id === 'adjustment') return false;
            if (t.exclude_from_balance) return false;
            if (t.exclude_from_budget) return false;
            if (t.budget_amount === 0) return false;

            const d = new Date(t.date);
            const lastMonthDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1);
            return d.getFullYear() === lastMonthDate.getFullYear() && d.getMonth() === lastMonthDate.getMonth();
        });

        expenseCategories.forEach(category => {
            let sum = 0;
            lastMonthExpenses.forEach(t => {
                if (category.subCategories.some(sub => sub.id === t.category_id)) {
                    const budgetAmt = t.budget_amount !== null && t.budget_amount !== undefined ? t.budget_amount : Math.abs(t.amount);
                    sum += budgetAmt;
                }
            });
            usage[category.id] = sum;
        });

        return usage;
    }, [transactions, selectedDate, expenseCategories]);

    useEffect(() => {
        const newLocalBudgets: Record<string, string> = {};
        budgets.forEach(b => {
            newLocalBudgets[b.category_id] = b.amount.toString();
        });
        setLocalBudgets(newLocalBudgets);
    }, [budgets]);

    useEffect(() => {
        setLocalExpectedMonthlyIncome(expectedMonthlyIncome ? expectedMonthlyIncome.toString() : '');
    }, [expectedMonthlyIncome]);

    useEffect(() => {
        setLocalSavingsGoal(savingsGoal.toString());
    }, [savingsGoal]);

    const handleSave = async () => {
        try {
            // 月収予想の保存
            const expectedIncome = parseInt(localExpectedMonthlyIncome) || 0;
            await updateExpectedMonthlyIncome(expectedIncome, monthStr);

            // 希望貯金額の保存
            const savingsAmount = parseInt(localSavingsGoal) || 0;
            await updateSavingsGoal(savingsAmount, monthStr);

            // カテゴリ別予算の保存
            for (const categoryId in localBudgets) {
                const amount = parseInt(localBudgets[categoryId]) || 0;
                await upsertBudget({
                    month: monthStr,
                    category_id: categoryId,
                    amount: amount
                });
            }
            Alert.alert('成功', '設定を保存しました');
        } catch (e) {
            Alert.alert('エラー', '保存に失敗しました');
        }
    };

    const changeMonth = (offset: number) => {
        const next = new Date(selectedDate);
        next.setMonth(next.getMonth() + offset);
        setSelectedDate(next);
    };

    const totalBudget = useMemo(() => {
        return Object.values(localBudgets).reduce((sum, val) => sum + (parseInt(val) || 0), 0);
    }, [localBudgets]);

    const targetBudget = useMemo(() => {
        const expectedIncome = parseInt(localExpectedMonthlyIncome) || 0;
        const savings = parseInt(localSavingsGoal) || 0;
        return Math.max(0, (expectedIncome || averageMonthlyIncome) - savings);
    }, [averageMonthlyIncome, localExpectedMonthlyIncome, localSavingsGoal]);

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ flex: 1, backgroundColor: colors.background }}
        >
            <Stack.Screen options={{
                headerShown: true,
                title: '予算設定',
                headerLeft: () => (
                    <TouchableOpacity
                        onPress={() => router.back()}
                        hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
                        style={{
                            minWidth: 44,
                            minHeight: 44,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginLeft: 4,
                        }}
                    >
                        <ChevronLeft size={24} color={colors.indigo} />
                    </TouchableOpacity>
                ),
                headerRight: () => (
                    <TouchableOpacity
                        onPress={handleSave}
                        hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
                        activeOpacity={0.7}
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: colors.indigo,
                            paddingHorizontal: 14,
                            paddingVertical: 7,
                            borderRadius: 18,
                            minHeight: 36,
                            marginRight: 4,
                            shadowColor: colors.indigo,
                            shadowOffset: { width: 0, height: 2 },
                            shadowOpacity: 0.2,
                            shadowRadius: 3,
                            elevation: 2,
                        }}
                    >
                        <Save size={16} color="white" />
                        <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 13, marginLeft: 5 }}>保存</Text>
                    </TouchableOpacity>
                ),
                headerStyle: { backgroundColor: colors.background },
                headerTintColor: colors.text,
                headerShadowVisible: false,
            }} />

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 100 }}>
                {/* 1. 統計・目標セクション */}
                <View style={{ padding: 20 }}>
                    <View style={{ backgroundColor: colors.card, borderRadius: 24, padding: 20, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 2 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 24 }}>
                            <TouchableOpacity
                                onPress={() => changeMonth(-1)}
                                accessibilityRole="button"
                                accessibilityLabel="前の月"
                                activeOpacity={0.7}
                                style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 26, backgroundColor: colors.indigoSub }}
                            >
                                <ChevronLeft size={24} color={colors.indigo} />
                            </TouchableOpacity>
                            <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text, minWidth: 150, textAlign: 'center' }}>
                                {selectedDate.getFullYear()}年 {selectedDate.getMonth() + 1}月
                            </Text>
                            <TouchableOpacity
                                onPress={() => changeMonth(1)}
                                accessibilityRole="button"
                                accessibilityLabel="次の月"
                                activeOpacity={0.7}
                                style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 26, backgroundColor: colors.indigoSub }}
                            >
                                <ChevronRight size={24} color={colors.indigo} />
                            </TouchableOpacity>
                        </View>

                        {/* 先月分の収支カード */}
                        <View
                            style={{
                                backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                                borderRadius: 20,
                                padding: 16,
                                marginBottom: 14,
                                borderWidth: 1,
                                borderColor: colors.border,
                            }}
                        >
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <Calendar size={16} color={colors.indigo} />
                                    <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.text, marginLeft: 6 }}>
                                        先月（{lastMonthTotals.month}月）の実績収支
                                    </Text>
                                </View>
                                <View
                                    style={{
                                        backgroundColor: lastMonthTotals.balance >= 0 ? colors.greenSub : (isDark ? '#451a1a' : '#fef2f2'),
                                        paddingHorizontal: 10,
                                        paddingVertical: 3,
                                        borderRadius: 12,
                                    }}
                                >
                                    <Text
                                        style={{
                                            fontSize: 13,
                                            fontWeight: 'black',
                                            color: lastMonthTotals.balance >= 0 ? colors.green : '#ef4444',
                                        }}
                                    >
                                        収支 {lastMonthTotals.balance >= 0 ? '+' : ''}¥{lastMonthTotals.balance.toLocaleString()}
                                    </Text>
                                </View>
                            </View>

                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <View style={{ flex: 1, backgroundColor: colors.greenSub, padding: 12, borderRadius: 14 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                        <TrendingUp size={13} color={colors.green} />
                                        <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.green, marginLeft: 4 }}>先月収入</Text>
                                    </View>
                                    <Text style={{ fontSize: 16, fontWeight: 'black', color: isDark ? '#fff' : '#064e3b' }}>
                                        ¥{lastMonthTotals.income.toLocaleString()}
                                    </Text>
                                </View>

                                <View style={{ flex: 1, backgroundColor: isDark ? '#451a1a' : '#fef2f2', padding: 12, borderRadius: 14 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                        <TrendingDown size={13} color="#ef4444" />
                                        <Text style={{ fontSize: 11, fontWeight: 'bold', color: '#ef4444', marginLeft: 4 }}>先月支出</Text>
                                    </View>
                                    <Text style={{ fontSize: 16, fontWeight: 'black', color: isDark ? '#fff' : '#451a1a' }}>
                                        ¥{lastMonthTotals.expense.toLocaleString()}
                                    </Text>
                                </View>
                            </View>

                            {lastMonthTotalBudget > 0 && (
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        marginTop: 10,
                                        paddingTop: 8,
                                        borderTopWidth: 1,
                                        borderTopColor: colors.border,
                                    }}
                                >
                                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                                        先月予算合計: ¥{lastMonthTotalBudget.toLocaleString()}
                                    </Text>
                                    <Text
                                        style={{
                                            fontSize: 11,
                                            fontWeight: 'bold',
                                            color: lastMonthTotals.expense <= lastMonthTotalBudget ? colors.green : '#ef4444',
                                        }}
                                    >
                                        {lastMonthTotals.expense <= lastMonthTotalBudget
                                            ? `¥${(lastMonthTotalBudget - lastMonthTotals.expense).toLocaleString()} 予算内`
                                            : `¥${(lastMonthTotals.expense - lastMonthTotalBudget).toLocaleString()} 超過`}
                                    </Text>
                                </View>
                            )}
                        </View>

                        {/* 固定支出情報カード */}
                        <TouchableOpacity
                            onPress={() => router.push('/settings/fixed-expenses' as any)}
                            activeOpacity={0.7}
                            style={{
                                backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                                borderRadius: 20,
                                padding: 14,
                                marginBottom: 14,
                                borderWidth: 1,
                                borderColor: colors.border,
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                            }}
                        >
                            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                <View
                                    style={{
                                        width: 36,
                                        height: 36,
                                        borderRadius: 12,
                                        backgroundColor: colors.indigoSub,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <Repeat size={18} color={colors.indigo} />
                                </View>
                                <View style={{ marginLeft: 10, flex: 1 }}>
                                    <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.textMuted }}>毎月の固定支出合計</Text>
                                    <Text style={{ fontSize: 15, fontWeight: 'black', color: colors.text, marginTop: 2 }}>
                                        ¥{totalFixedExpenses.toLocaleString()} <Text style={{ fontSize: 10, fontWeight: 'normal', color: colors.textMuted }}>({activeFixedExpenses.length}件 有効)</Text>
                                    </Text>
                                </View>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text style={{ fontSize: 12, color: colors.indigo, fontWeight: 'bold' }}>設定・管理</Text>
                                <ChevronRight size={16} color={colors.indigo} />
                            </View>
                        </TouchableOpacity>

                        <View style={{ flexDirection: 'row', gap: 12, marginBottom: 8 }}>
                            <View style={{ flex: 1, backgroundColor: colors.greenSub, padding: 16, borderRadius: 20 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                                    <TrendingUp size={16} color={colors.green} />
                                    <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.green, marginLeft: 6 }}>平均月収 (6ヶ月)</Text>
                                </View>
                                <Text style={{ fontSize: 18, fontWeight: 'black', color: isDark ? '#fff' : '#064e3b' }}>
                                    ¥{averageMonthlyIncome.toLocaleString()}
                                </Text>
                            </View>

                            <View style={{ flex: 1, backgroundColor: isDark ? '#451a1a' : '#fef2f2', padding: 16, borderRadius: 20 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                                    <TrendingDown size={16} color="#ef4444" />
                                    <Text style={{ fontSize: 12, fontWeight: 'bold', color: '#ef4444', marginLeft: 6 }}>平均支出 (6ヶ月)</Text>
                                </View>
                                <Text style={{ fontSize: 18, fontWeight: 'black', color: isDark ? '#fff' : '#451a1a' }}>
                                    ¥{averageMonthlyExpense.toLocaleString()}
                                </Text>
                            </View>
                        </View>

                        <View style={{ backgroundColor: colors.greenSub, padding: 16, borderRadius: 20, marginBottom: 12 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                                <TrendingUp size={16} color={colors.green} />
                                <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.green, marginLeft: 6 }}>自身の月収予想</Text>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text style={{ fontSize: 14, color: isDark ? '#fff' : '#064e3b', marginRight: 4 }}>¥</Text>
                                <TextInput
                                    style={{ fontSize: 18, fontWeight: 'black', color: isDark ? '#fff' : '#064e3b', flex: 1, padding: 0 }}
                                    keyboardType="numeric"
                                    value={localExpectedMonthlyIncome}
                                    onChangeText={(text) => setLocalExpectedMonthlyIncome(text.replace(/[^0-9]/g, ''))}
                                    placeholder="未設定（平均月収を使用）"
                                    placeholderTextColor={isDark ? '#94a3b8' : '#6ee7b7'}
                                />
                                <Text style={{ fontSize: 12, color: isDark ? '#fff' : '#064e3b', marginLeft: 2 }}>円 / 月</Text>
                            </View>
                        </View>

                        <TouchableOpacity
                            onPress={() => setShowIncomeSettings(true)}
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                alignSelf: 'flex-end',
                                marginBottom: 16,
                                paddingRight: 4
                            }}
                        >
                            <Settings size={12} color={colors.textMuted} />
                            <Text style={{ fontSize: 11, color: colors.textMuted, marginLeft: 4 }}>平均月収の計算対象を設定</Text>
                        </TouchableOpacity>

                        <View style={{ flex: 1, backgroundColor: colors.amberSub, padding: 16, borderRadius: 20, marginBottom: 20 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                                <Target size={16} color={colors.amber} />
                                <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.amber, marginLeft: 6 }}>希望貯金額</Text>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text style={{ fontSize: 14, color: isDark ? '#fff' : '#451a03', marginRight: 4 }}>¥</Text>
                                <TextInput
                                    style={{ fontSize: 18, fontWeight: 'black', color: isDark ? '#fff' : '#451a03', flex: 1, padding: 0 }}
                                    keyboardType="numeric"
                                    value={localSavingsGoal}
                                    onChangeText={(text) => setLocalSavingsGoal(text.replace(/[^0-9]/g, ''))}
                                    placeholder="0"
                                    placeholderTextColor={isDark ? '#94a3b8' : '#a8a29e'}
                                />
                                <Text style={{ fontSize: 12, color: isDark ? '#fff' : '#451a03', marginLeft: 2 }}>円</Text>
                            </View>
                        </View>

                        <View style={{ backgroundColor: colors.indigoSub, padding: 20, borderRadius: 20 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <Lightbulb size={18} color={colors.indigo} />
                                    <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.indigo, marginLeft: 8 }}>予算の目安</Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                    <Text style={{ fontSize: 20, fontWeight: 'black', color: colors.indigo }}>
                                        ¥{targetBudget.toLocaleString()}
                                    </Text>
                                    <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 2 }}>
                                        (月収予想 - 希望貯金額)
                                    </Text>
                                </View>
                            </View>

                            <View style={{ height: 1, backgroundColor: colors.indigo, opacity: 0.1, marginBottom: 12 }} />

                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.textMuted }}>現在の予算合計</Text>
                                <Text style={{ fontSize: 20, fontWeight: 'black', color: totalBudget > targetBudget ? colors.amber : colors.text }}>
                                    ¥{totalBudget.toLocaleString()}
                                </Text>
                            </View>
                            {totalFixedExpenses > 0 && targetBudget > 0 && (
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                                    <Text style={{ fontSize: 10, color: colors.textMuted }}>
                                        固定費: ¥{totalFixedExpenses.toLocaleString()}
                                    </Text>
                                    <Text style={{ fontSize: 10, color: colors.textMuted }}>
                                        変動費目安: ¥{Math.max(0, targetBudget - totalFixedExpenses).toLocaleString()}
                                    </Text>
                                </View>
                            )}
                            {totalBudget > targetBudget && targetBudget > 0 && (
                                <Text style={{ fontSize: 11, color: colors.amber, marginTop: 4, fontWeight: 'bold', textAlign: 'right' }}>
                                    目安を ¥{(totalBudget - targetBudget).toLocaleString()} 超過しています
                                </Text>
                            )}
                        </View>
                    </View>
                </View>

                {/* 2. カテゴリ別予算セクション */}
                <View style={{ paddingHorizontal: 20 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, marginLeft: 4 }}>
                        <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1 }}>
                            カテゴリ別予算
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                            <TouchableOpacity
                                onPress={() => {
                                    Alert.alert(
                                        '先月予算のコピー',
                                        '先月の予算設定を今月の入力欄にコピーしますか？（保存するまで確定されません）',
                                        [
                                            { text: 'キャンセル', style: 'cancel' },
                                            {
                                                text: 'コピーする',
                                                onPress: () => {
                                                    const newBudgets: Record<string, string> = {};
                                                    expenseCategories.forEach(cat => {
                                                        if (lastMonthBudgets[cat.id] !== undefined) {
                                                            newBudgets[cat.id] = String(lastMonthBudgets[cat.id]);
                                                        }
                                                    });
                                                    setLocalBudgets(prev => ({ ...prev, ...newBudgets }));
                                                }
                                            }
                                        ]
                                    );
                                }}
                                style={{
                                    backgroundColor: isDark ? '#334155' : '#f1f5f9',
                                    paddingHorizontal: 8,
                                    paddingVertical: 5,
                                    borderRadius: 8,
                                }}
                            >
                                <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.indigo }}>先月予算をコピー</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => {
                                    Alert.alert(
                                        '先月使用量の反映',
                                        '先月の実績使用量を今月の予算入力欄に反映しますか？（保存するまで確定されません）',
                                        [
                                            { text: 'キャンセル', style: 'cancel' },
                                            {
                                                text: '反映する',
                                                onPress: () => {
                                                    const newBudgets: Record<string, string> = {};
                                                    expenseCategories.forEach(cat => {
                                                        if (lastMonthUsageByCategory[cat.id] !== undefined) {
                                                            newBudgets[cat.id] = String(lastMonthUsageByCategory[cat.id]);
                                                        }
                                                    });
                                                    setLocalBudgets(prev => ({ ...prev, ...newBudgets }));
                                                }
                                            }
                                        ]
                                    );
                                }}
                                style={{
                                    backgroundColor: isDark ? '#334155' : '#f1f5f9',
                                    paddingHorizontal: 8,
                                    paddingVertical: 5,
                                    borderRadius: 8,
                                }}
                            >
                                <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.indigo }}>先月実績を反映</Text>
                            </TouchableOpacity>
                        </View>
                    </View>

                    {expenseCategories.map(category => {
                        const IconComp = CATEGORY_ICONS[category.icon] || Save;
                        const catFixedAmount = fixedExpensesByCategory[category.id] || 0;
                        const lastBudget = lastMonthBudgets[category.id] || 0;
                        const lastUsage = lastMonthUsageByCategory[category.id] || 0;
                        return (
                            <View key={category.id} style={{
                                backgroundColor: colors.card,
                                padding: 16,
                                borderRadius: 20,
                                marginBottom: 12,
                                shadowColor: '#000',
                                shadowOffset: { width: 0, height: 1 },
                                shadowOpacity: 0.05,
                                shadowRadius: 2,
                                elevation: 1
                            }}>
                                {/* 上段: カテゴリ情報と予算入力欄 */}
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                                        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: category.color + '20', alignItems: 'center', justifyContent: 'center' }}>
                                            <IconComp size={20} color={category.color} />
                                        </View>
                                        <View style={{ marginLeft: 12, flex: 1 }}>
                                            <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text }} numberOfLines={1}>
                                                {category.label}
                                            </Text>
                                            {catFixedAmount > 0 && (
                                                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.indigoSub, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, alignSelf: 'flex-start', marginTop: 3 }}>
                                                    <Repeat size={10} color={colors.indigo} style={{ marginRight: 3 }} />
                                                    <Text style={{ fontSize: 10, fontWeight: 'bold', color: colors.indigo }}>
                                                        固定支出: ¥{catFixedAmount.toLocaleString()}
                                                    </Text>
                                                </View>
                                            )}
                                        </View>
                                    </View>

                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                        <TextInput
                                            style={{
                                                backgroundColor: colors.inputBg,
                                                color: colors.text,
                                                paddingHorizontal: 12,
                                                paddingVertical: 8,
                                                borderRadius: 10,
                                                textAlign: 'right',
                                                fontSize: 16,
                                                fontWeight: 'bold',
                                                width: 110,
                                            }}
                                            keyboardType="numeric"
                                            value={localBudgets[category.id] || ''}
                                            onChangeText={(text) => {
                                                setLocalBudgets(prev => ({ ...prev, [category.id]: text.replace(/[^0-9]/g, '') }));
                                            }}
                                            placeholder="0"
                                            placeholderTextColor={colors.textMuted}
                                        />
                                        <Text style={{ marginLeft: 6, color: colors.textMuted, fontSize: 13, fontWeight: 'bold' }}>円</Text>
                                    </View>
                                </View>

                                {/* 下段: 過去実績（先月予算/使用量、6ヶ月平均/最大） */}
                                <View style={{
                                    marginTop: 12,
                                    paddingTop: 10,
                                    borderTopWidth: 1,
                                    borderTopColor: isDark ? '#334155' : '#f1f5f9',
                                    gap: 5
                                }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                                            先月予算: <Text style={{ color: colors.text, fontWeight: '600' }}>¥{lastBudget.toLocaleString()}</Text>
                                        </Text>
                                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                                            先月使用量: <Text style={{ color: colors.text, fontWeight: '600' }}>¥{lastUsage.toLocaleString()}</Text>
                                            {lastBudget > 0 && (
                                                <Text style={{ fontWeight: 'bold', color: lastUsage <= lastBudget ? colors.green : '#ef4444' }}>
                                                    {lastUsage <= lastBudget ? ` (-¥${(lastBudget - lastUsage).toLocaleString()})` : ` (+¥${(lastUsage - lastBudget).toLocaleString()})`}
                                                </Text>
                                            )}
                                        </Text>
                                    </View>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                                            過去6ヶ月平均: <Text style={{ color: colors.text, fontWeight: '600' }}>¥{(averageMonthlyExpensesByCategory[category.id] || 0).toLocaleString()}</Text>
                                        </Text>
                                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                                            最大: <Text style={{ color: colors.text, fontWeight: '600' }}>¥{(maxMonthlyExpensesByCategory[category.id] || 0).toLocaleString()}</Text>
                                        </Text>
                                    </View>
                                </View>
                            </View>
                        );
                    })}

                    <TouchableOpacity
                        onPress={handleSave}
                        style={{
                            backgroundColor: colors.indigo,
                            paddingVertical: 18,
                            borderRadius: 24,
                            alignItems: 'center',
                            marginTop: 10,
                            shadowColor: colors.indigo,
                            shadowOffset: { width: 0, height: 4 },
                            shadowOpacity: 0.3,
                            shadowRadius: 8,
                            elevation: 4
                        }}
                    >
                        <Text style={{ color: 'white', fontSize: 16, fontWeight: 'bold' }}>設定を保存する</Text>
                    </TouchableOpacity>
                </View>
            </ScrollView>

            <Modal
                visible={showIncomeSettings}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setShowIncomeSettings(false)}
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
                    <View style={{
                        backgroundColor: colors.card,
                        borderTopLeftRadius: 32,
                        borderTopRightRadius: 32,
                        padding: 24,
                        maxHeight: '80%'
                    }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                            <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text }}>計算に含める収入カテゴリ</Text>
                        </View>

                        <Text style={{ fontSize: 14, color: colors.textMuted, marginBottom: 20 }}>
                            平均月収の計算に含めるカテゴリを選択してください。選択を外したカテゴリの収入は計算から除外されます。
                        </Text>

                        <ScrollView>
                            {incomeCategories.map(category => {
                                const isSelected = incomeCategoryIdsForAverage.length === 0 || incomeCategoryIdsForAverage.includes(category.id);
                                const IconComp = CATEGORY_ICONS[category.icon] || Save;
                                return (
                                    <TouchableOpacity
                                        key={category.id}
                                        onPress={async () => {
                                            let newIds = [...incomeCategoryIdsForAverage];
                                            if (newIds.length === 0) {
                                                // もし空（＝全て選択）なら、今のカテゴリ以外を全て入れる
                                                newIds = incomeCategories.map(c => c.id);
                                            }

                                            if (newIds.includes(category.id)) {
                                                newIds = newIds.filter(id => id !== category.id);
                                            } else {
                                                newIds.push(category.id);
                                            }

                                            // 全て選択されている状態なら空にする（デフォルト）
                                            if (newIds.length === incomeCategories.length) {
                                                newIds = [];
                                            }

                                            await updateIncomeCategoriesForAverage(newIds);
                                        }}
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            paddingVertical: 16,
                                            borderBottomWidth: 1,
                                            borderBottomColor: colors.border
                                        }}
                                    >
                                        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: category.color + '20', alignItems: 'center', justifyContent: 'center' }}>
                                            <IconComp size={20} color={category.color} />
                                        </View>
                                        <Text style={{ flex: 1, marginLeft: 12, fontSize: 16, fontWeight: 'bold', color: colors.text }}>
                                            {category.label}
                                        </Text>
                                        <View style={{
                                            width: 24,
                                            height: 24,
                                            borderRadius: 12,
                                            backgroundColor: isSelected ? colors.indigo : 'transparent',
                                            borderWidth: isSelected ? 0 : 2,
                                            borderColor: colors.border,
                                            alignItems: 'center',
                                            justifyContent: 'center'
                                        }}>
                                            {isSelected && <Check size={16} color="white" />}
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>

                        <TouchableOpacity
                            onPress={() => setShowIncomeSettings(false)}
                            style={{
                                backgroundColor: colors.indigo,
                                paddingVertical: 16,
                                borderRadius: 20,
                                alignItems: 'center',
                                marginTop: 24,
                                marginBottom: Platform.OS === 'ios' ? 20 : 0
                            }}
                        >
                            <Text style={{ color: 'white', fontSize: 16, fontWeight: 'bold' }}>閉じる</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </KeyboardAvoidingView>
    );
}
