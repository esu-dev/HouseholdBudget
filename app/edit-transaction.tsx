import { zodResolver } from '@hookform/resolvers/zod';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useNavigation, useRouter } from 'expo-router';
import { ArrowDownCircle, ArrowUpCircle, Building2, Calendar, CircleEllipsis, Clock3, Coins, CreditCard, ExternalLink, FileUp, Plus, Smartphone, Store, Tag, Trash2, Wallet, X, ZapOff } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Alert, InputAccessoryView, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as z from 'zod';
import { CATEGORY_ICONS } from '../constants/categories';
import { useAppColorScheme } from '../hooks/useAppColorScheme';
import { csvImportService } from '../services/csvImportService';
import { databaseService } from '../services/database';
import { useTransactionStore } from '../store/useTransactionStore';
import { TransactionBadges } from '../components/TransactionBadges';



const schema = z.object({
  type: z.enum(['expense', 'income', 'transfer']),
  amount: z.string().min(1, '金額を入力してください').refine((val) => !isNaN(Number(val)), '数値で入力してください'),
  category_id: z.string().optional(),
  account_id: z.string().min(1, 'アカウントを選択してください'),
  to_account_id: z.string().optional(),
  date: z.date(),
  payee: z.string().optional(),
  memo: z.string().optional(),
  fee: z.string().optional(),
  ignore_learning: z.boolean().optional(),
  is_deferred: z.boolean().optional(),
  exclude_from_balance: z.boolean().optional(),
  exclude_from_budget: z.boolean().optional(),
  budget_amount: z.string().optional(),
  is_planned: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
}).refine(data => {
  if (data.type === 'transfer') return !!data.to_account_id && data.account_id !== data.to_account_id;
  return !!data.category_id;
}, {
  message: "入力内容を確認してください",
  path: ["category_id"]
});

type FormData = z.infer<typeof schema>;

export default function EditTransactionScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const colorScheme = useAppColorScheme();
  const isDark = colorScheme === 'dark';

  const { transactions, addTransaction, addTransactions, updateTransaction, deleteTransaction, accounts, fetchData, editingTransaction, setEditingTransaction, majorCategories, addTransfer, addMinorCategory, addMajorCategory } = useTransactionStore();
  const [tagInput, setTagInput] = useState('');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedMajorId, setSelectedMajorId] = useState<string | null>(null);
  const [budgetMode, setBudgetMode] = useState<'full' | 'custom' | 'depreciation' | 'exclude'>('full');
  const [depreciationMonths, setDepreciationMonths] = useState('12');
  const [isImporting, setIsImporting] = useState(false);
  const [isNewCategoryModalVisible, setIsNewCategoryModalVisible] = useState(false);
  const [isNewMajorModalVisible, setIsNewMajorModalVisible] = useState(false);
  const [newCategoryLabel, setNewCategoryLabel] = useState('');
  const [newMajorLabel, setNewMajorLabel] = useState('');
  const [newMajorColor, setNewMajorColor] = useState('#6366f1');
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [missingAccountMappings, setMissingAccountMappings] = useState<string[]>([]);
  const [isMappingModalVisible, setIsMappingModalVisible] = useState(false);
  const [pendingCsvResult, setPendingCsvResult] = useState<any>(null);
  const [localAccountMappings, setLocalAccountMappings] = useState<Record<string, string>>({});

  // 重複取引の置換・新規追加選択用ステート
  const [duplicateCandidates, setDuplicateCandidates] = useState<any[]>([]);
  const [isDuplicateModalVisible, setIsDuplicateModalVisible] = useState(false);
  const [pendingImportTransactions, setPendingImportTransactions] = useState<any[]>([]);
  const [pendingAccountId, setPendingAccountId] = useState<string>('');

  const [emailTransactions, setEmailTransactions] = useState<any[]>([]);
  const [isManualSelectModalVisible, setIsManualSelectModalVisible] = useState(false);
  const [activeCandidateId, setActiveCandidateId] = useState<number | null>(null);

  const sortedEmailTransactions = React.useMemo(() => {
    if (activeCandidateId === null) return [];
    const candidate = duplicateCandidates.find(c => c.id === activeCandidateId);
    if (!candidate) return [];
    const csvTx = candidate.csvTx;

    return [...emailTransactions].sort((a, b) => {
      const aAmtDiff = Math.abs(Math.abs(a.amount) - Math.abs(csvTx.amount));
      const bAmtDiff = Math.abs(Math.abs(b.amount) - Math.abs(csvTx.amount));
      
      // Exact amount match first
      if (aAmtDiff === 0 && bAmtDiff > 0) return -1;
      if (bAmtDiff === 0 && aAmtDiff > 0) return 1;

      // Then by amount diff
      if (aAmtDiff !== bAmtDiff) return aAmtDiff - bAmtDiff;

      // Then by date proximity
      const csvDate = new Date(csvTx.date).getTime();
      const aDateDiff = Math.abs(new Date(a.date).getTime() - csvDate);
      const bDateDiff = Math.abs(new Date(b.date).getTime() - csvDate);
      return aDateDiff - bDateDiff;
    });
  }, [emailTransactions, duplicateCandidates, activeCandidateId]);

  // 最後に反映した取引IDを保持して、不必要なリセットを防ぐ
  const lastResolvedId = useRef<number | string | null | undefined>(undefined);

  const colors = {
    background: isDark ? '#0f172a' : '#f8fafc',
    card: isDark ? '#1e293b' : 'white',
    text: isDark ? '#f1f5f9' : '#0f172a',
    textMuted: isDark ? '#94a3b8' : '#64748b',
    border: isDark ? '#334155' : '#e2e8f0',
    inputBg: isDark ? '#273549' : '#f8fafc',
    primary: '#6366f1',
    primarySub: isDark ? '#312e81' : '#eef2ff',
    expense: '#ef4444',
    income: '#22c55e',
    danger: '#ef4444',
  };

  const { control, handleSubmit, formState: { errors }, setValue, watch, reset } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: 'expense',
      amount: '',
      category_id: '',
      account_id: 'cash',
      to_account_id: '',
      date: new Date(),
      payee: '',
      memo: '',
      fee: '',
      ignore_learning: false,
      is_deferred: false,
      exclude_from_balance: false,
      exclude_from_budget: false,
      budget_amount: '',
      is_planned: false,
      tags: [],
    },
  });

  const transactionType = watch('type');
  const watchAmount = watch('amount');
  const selectedMinorId = watch('category_id');
  const selectedAccountId = watch('account_id');
  const selectedToAccountId = watch('to_account_id');
  const selectedDate = watch('date');
  const payee = watch('payee');
  const isDeferred = watch('is_deferred');
  const isPlanned = watch('is_planned');

  const selectedAccount = accounts.find(a => a.id === selectedAccountId);
  const isCardAccount = selectedAccount?.type === 'card';

  const currentMajorCategories = React.useMemo(() =>
    majorCategories.filter(c => c.type === transactionType)
    , [majorCategories, transactionType]);

  const selectedMajor = currentMajorCategories.find(c => c.id === selectedMajorId);

  // マウント時のみデータをフェッチ
  useEffect(() => {
    fetchData();
  }, []);

  // 支払先の入力に応じてカテゴリを自動設定
  useEffect(() => {
    const lookupCategoryAndIgnoreStatus = async () => {
      if (payee && payee.trim().length > 0) {
        // カテゴリの自動設定 (新規入力時のみ)
        if (!selectedMinorId && !editingTransaction) {
          const categoryId = await databaseService.getCategoryByPayee(payee.trim());
          if (categoryId) {
            setValue('category_id', categoryId);
            const major = majorCategories.find(maj => maj.subCategories.some(min => min.id === categoryId));
            if (major) setSelectedMajorId(major.id);
          }
        }

        // 除外ステータスの確認
        const isIgnored = await databaseService.isPayeeIgnored(payee.trim());
        setValue('ignore_learning', isIgnored);
      } else {
        setValue('ignore_learning', false);
      }
    };

    const timer = setTimeout(lookupCategoryAndIgnoreStatus, 600);
    return () => clearTimeout(timer);
  }, [payee, majorCategories]);

  // 取引データの初期化ロジック
  useEffect(() => {
    // すでにこの取引データを反映済みなら何もしない
    if (lastResolvedId.current === (editingTransaction?.id || null)) return;

    if (editingTransaction) {
      const type = editingTransaction.amount > 0 ? 'income' : 'expense';
      setValue('type', type);
      setValue('amount', Math.abs(editingTransaction.amount).toString());
      setValue('category_id', editingTransaction.category_id);
      setValue('account_id', editingTransaction.account_id);
      setValue('to_account_id', editingTransaction.to_account_id || '');
      setValue('date', new Date(editingTransaction.date));
      setValue('payee', editingTransaction.payee || '');
      setValue('memo', editingTransaction.memo || '');
      setValue('fee', editingTransaction.fee ? editingTransaction.fee.toString() : '');
      setValue('is_deferred', editingTransaction.is_deferred || false);
      setValue('exclude_from_balance', editingTransaction.exclude_from_balance || false);

      const isExcluded = editingTransaction.exclude_from_budget || false;
      const bAmt = editingTransaction.budget_amount;
      if (isExcluded) {
        setBudgetMode('exclude');
        setValue('budget_amount', '');
      } else if (bAmt !== null && bAmt !== undefined) {
        setBudgetMode('custom');
        setValue('budget_amount', bAmt.toString());
      } else {
        setBudgetMode('full');
        setValue('budget_amount', '');
      }
      setValue('exclude_from_budget', isExcluded);

      setValue('is_planned', editingTransaction.is_planned || false);
      setValue('tags', editingTransaction.tags || []);

      if (editingTransaction.transfer_id) {
        setValue('type', 'transfer');
        // 他のアカウント（振替先）を探すロジックが必要だが、一旦シンプルに
      }

      const major = majorCategories.find(maj => maj.subCategories.some(min => min.id === editingTransaction.category_id));
      if (major) setSelectedMajorId(major.id);
    } else {
      reset({
        type: 'expense',
        amount: '',
        category_id: '',
        account_id: 'cash',
        date: new Date(),
        payee: '',
        memo: '',
        fee: '',
        is_deferred: false,
        exclude_from_balance: false,
        exclude_from_budget: false,
        budget_amount: '',
        is_planned: false,
        tags: [],
      });
      setBudgetMode('full');
      setSelectedMajorId(null);
    }

    lastResolvedId.current = editingTransaction?.id || null;
  }, [editingTransaction]); // majorCategoriesを依存関係から外す

  const navigateAfterAction = () => {
    reset();
    setEditingTransaction(null);

    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handleCsvImport = async (accountId: string, cardType: any) => {
    if (isImporting) return;
    setIsImporting(true);
    try {
      const result = await csvImportService.pickAndParseCsv(cardType, accountId);
      if (result.missingMappings.length > 0) {
        setPendingCsvResult(result);
        setMissingAccountMappings(result.missingMappings);
        setLocalAccountMappings({});
        setIsMappingModalVisible(true);
      } else if (result.transactions.length > 0) {
        const existingTransactions = await databaseService.getAllTransactions();
        const emailTxs = existingTransactions.filter(t => {
          const isEmailTx = t.import_hash !== null && /^(mock_msg|[0-9a-f]{16})/.test(t.import_hash);
          return t.account_id === accountId && isEmailTx;
        });
        setEmailTransactions(emailTxs);

        // 全CSVインポートで常に置換確認モーダルを表示する（新規追加 or 置換をユーザーが選べるよう）
        setPendingImportTransactions(result.transactions);
        setPendingAccountId(accountId);
        const candidates = result.transactions.map((t, idx) => ({
          id: idx,
          csvTx: t,
          existingTx: t.duplicateEmailCandidate,
          resolution: t.duplicateEmailCandidate ? 'replace' : 'new'
        }));
        setDuplicateCandidates(candidates);
        setIsDuplicateModalVisible(true);
      } else {
        await databaseService.updateLastImportedAt(accountId, new Date().toISOString());
        await fetchData();
        Alert.alert('情報', 'インポートする新しい取引はありませんでした');
      }
    } catch (error) {
      console.log(error);
      Alert.alert('エラー', 'CSVの読み込みに失敗しました');
    } finally {
      setIsImporting(false);
    }
  };

  const handleSaveMappingsAndImport = async () => {
    if (!pendingCsvResult) return;

    try {
      // 紐付けを保存
      for (const [extName, intId] of Object.entries(localAccountMappings)) {
        await databaseService.setCsvAccountMapping(extName, intId);
      }

      // 再度パース（新しい紐付けを反映させるため）
      const mappings = await databaseService.getAllPayeeCategoryMappings();
      const existingTransactions = await databaseService.getAllTransactions();
      const accountMappings = await databaseService.getAllCsvAccountMappings();

      const rakutenId = await databaseService.getSetting('gmail_account_id_rakuten');
      const jcbId = await databaseService.getSetting('gmail_account_id_jcb');
      const isEmailImportAccount = [rakutenId, jcbId].filter(id => id !== null).includes(pendingCsvResult.accountId);

      const { transactions } = csvImportService.mapCsvToTransactions(
        pendingCsvResult.rawData,
        pendingCsvResult.cardType,
        pendingCsvResult.accountId,
        mappings,
        existingTransactions,
        accountMappings,
        isEmailImportAccount
      );

      setIsMappingModalVisible(false);
      setPendingCsvResult(null);
      setMissingAccountMappings([]);
      setLocalAccountMappings({});

      if (transactions.length > 0) {
        const emailTxs = existingTransactions.filter(t => {
          const isEmailTx = t.import_hash !== null && /^(mock_msg|[0-9a-f]{16})/.test(t.import_hash);
          return t.account_id === pendingCsvResult.accountId && isEmailTx;
        });
        setEmailTransactions(emailTxs);

        // 全CSVインポートで常に置換確認モーダルを表示する
        setPendingImportTransactions(transactions);
        setPendingAccountId(pendingCsvResult.accountId);
        const candidates = transactions.map((t, idx) => ({
          id: idx,
          csvTx: t,
          existingTx: t.duplicateEmailCandidate,
          resolution: t.duplicateEmailCandidate ? 'replace' : 'new'
        }));
        setDuplicateCandidates(candidates);
        setIsDuplicateModalVisible(true);
      } else {
        await databaseService.updateLastImportedAt(pendingCsvResult.accountId, new Date().toISOString());
        await fetchData();
        Alert.alert('情報', 'インポートする新しい取引はありませんでした');
      }
    } catch (error) {
      Alert.alert('エラー', 'インポート中にエラーが発生しました');
    }
  };

  const handleSaveDuplicateResolutions = async () => {
    setIsImporting(true);
    setIsDuplicateModalVisible(false);

    try {
      let importedCount = 0;
      let replacedCount = 0;

      for (const t of pendingImportTransactions) {
        const candidate = duplicateCandidates.find(c => c.csvTx === t);
        if (candidate) {
          if (candidate.resolution === 'replace') {
            const existingTx = candidate.existingTx;
            // 既存の取引カテゴリが'others'以外ならそれを引き継ぎ、そうでなければCSVのものを適用
            const finalCategory = (existingTx.category_id && existingTx.category_id !== 'others') ? existingTx.category_id : t.category_id;
            // 既存のメモがGmail自動インポート以外ならそれを引き継ぎ、そうでなければCSVのものを適用
            const finalMemo = (existingTx.memo && existingTx.memo !== 'Gmail自動インポート' && existingTx.memo !== 'Gmail自動インポート(Mock)') ? existingTx.memo : t.memo;

            // 置換時は 'csv_replaced_' プレフィックス付きのハッシュを保存する
            const replacedHash = existingTx.import_hash
              ? (existingTx.import_hash.startsWith('csv_replaced_') ? existingTx.import_hash : `csv_replaced_${existingTx.import_hash}`)
              : t.import_hash;

            await databaseService.updateTransaction({
              ...existingTx,
              amount: t.amount,
              date: t.date,
              payee: t.payee,
              memo: finalMemo,
              category_id: finalCategory,
              import_hash: replacedHash
            });
            replacedCount++;
          } else {
            // 新規作成
            await databaseService.addTransaction({
              amount: t.amount,
              category_id: t.category_id,
              account_id: t.account_id,
              date: t.date,
              memo: t.memo,
              payee: t.payee,
              import_hash: t.import_hash
            });
            importedCount++;
          }
        } else {
          // 通常の重複なし取引の追加
          await databaseService.addTransaction(t);
          importedCount++;
        }
      }

      const { creditCardPaymentService } = require('../services/creditCardPaymentService');
      await creditCardPaymentService.updateTransferForDate(pendingAccountId);
      await databaseService.updateLastImportedAt(pendingAccountId, new Date().toISOString());

      await fetchData();

      Alert.alert(
        'インポート完了',
        `CSVの取り込みが完了しました。\n(新規追加: ${importedCount}件、置換更新: ${replacedCount}件)`
      );

      setPendingImportTransactions([]);
      setDuplicateCandidates([]);
      setPendingAccountId('');
    } catch (e) {
      console.error(e);
      Alert.alert('エラー', '取引のインポートに失敗しました');
    } finally {
      setIsImporting(false);
    }
  };

  const toggleType = (type: 'expense' | 'income' | 'transfer') => {
    setValue('type', type);
    setValue('category_id', '');
    setValue('to_account_id', '');
    setSelectedMajorId(null);
  };

  const onSubmit = async (data: FormData) => {
    const amountNum = Number(data.amount);
    const amount = data.type === 'income' ? Math.abs(amountNum) : -Math.abs(amountNum);
    const feeNum = data.fee ? Math.abs(Number(data.fee)) : 0;

    let finalBudgetAmount: number | null = null;
    let finalExcludeFromBudget = false;
    const isDepreciation = budgetMode === 'depreciation' && data.type === 'expense';
    const depMonths = isDepreciation ? Math.min(120, Math.max(2, parseInt(depreciationMonths, 10) || 2)) : 1;
    const totalAbs = Math.abs(amountNum);
    const depBaseAmount = isDepreciation ? Math.floor(totalAbs / depMonths) : 0;
    const depRemainder = isDepreciation ? totalAbs - depBaseAmount * depMonths : 0;
    const depFirstAmount = depBaseAmount + depRemainder;
    const baseMemo = (data.memo || '').trim();
    const depTags = isDepreciation
      ? Array.from(new Set([...(data.tags || []), '減価償却']))
      : (data.tags || []);

    if (budgetMode === 'exclude') {
      finalExcludeFromBudget = true;
      finalBudgetAmount = 0;
    } else if (budgetMode === 'custom') {
      const parsed = data.budget_amount ? Number(data.budget_amount) : NaN;
      if (!isNaN(parsed) && parsed >= 0) {
        finalBudgetAmount = parsed;
        finalExcludeFromBudget = parsed === 0;
      } else {
        finalBudgetAmount = null;
        finalExcludeFromBudget = false;
      }
    } else if (isDepreciation) {
      finalExcludeFromBudget = false;
      finalBudgetAmount = depFirstAmount;
    } else {
      finalExcludeFromBudget = false;
      finalBudgetAmount = null;
    }

    const finalMemo = isDepreciation
      ? (baseMemo ? `[償却 1/${depMonths}回] ${baseMemo}` : `[償却 1/${depMonths}回]`)
      : (data.memo || null);

    // 自動学習除外設定の反映
    if (data.payee && data.payee.trim()) {
      if (data.ignore_learning) {
        await databaseService.addIgnoredPayee(data.payee.trim());
      } else {
        await databaseService.removeIgnoredPayee(data.payee.trim());
      }
    }

    if (editingTransaction) {
      if (data.type === 'transfer' && data.to_account_id) {
        // 振替の編集は一旦既存を削除して新規作成
        await deleteTransaction(editingTransaction.id);
        await addTransfer(data.account_id, data.to_account_id, amountNum, data.date.toISOString(), data.memo || null, feeNum);
      } else {
        const formatLocalDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        await updateTransaction({
          ...editingTransaction,
          amount,
          category_id: data.category_id || 'others',
          account_id: data.account_id,
          date: data.date.toISOString(),
          payee: data.payee || null,
          memo: finalMemo,
          transfer_id: null,
          fee: feeNum,
          is_deferred: !!data.is_deferred,
          exclude_from_balance: !!data.exclude_from_balance,
          exclude_from_budget: finalExcludeFromBudget,
          budget_amount: finalBudgetAmount,
          is_planned: !!data.is_planned,
          auto_delete_date: data.is_planned ? formatLocalDate(data.date) : null,
          tags: depTags
        });
      }
    } else {
      if (data.type === 'transfer' && data.to_account_id) {
        await addTransfer(data.account_id, data.to_account_id, amountNum, data.date.toISOString(), data.memo || null, feeNum);
      } else {
        const formatLocalDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        await addTransaction({
          amount,
          category_id: data.category_id || 'others',
          account_id: data.account_id,
          date: data.date.toISOString(),
          payee: data.payee || null,
          memo: finalMemo,
          fee: feeNum,
          is_deferred: !!data.is_deferred,
          exclude_from_balance: !!data.exclude_from_balance,
          exclude_from_budget: finalExcludeFromBudget,
          budget_amount: finalBudgetAmount,
          is_planned: !!data.is_planned,
          auto_delete_date: data.is_planned ? formatLocalDate(data.date) : null,
          tags: depTags
        });
      }
    }

    if (isDepreciation && depMonths > 1) {
      const extraTransactions = [];
      const baseDay = data.date.getDate();
      for (let i = 1; i < depMonths; i++) {
        const targetYear = data.date.getFullYear();
        const targetMonth = data.date.getMonth() + i;
        const lastDayOfTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
        const depDate = new Date(targetYear, targetMonth, Math.min(baseDay, lastDayOfTargetMonth));
        extraTransactions.push({
          amount: -depBaseAmount,
          category_id: data.category_id || 'others',
          account_id: data.account_id,
          date: depDate.toISOString(),
          payee: data.payee || null,
          memo: baseMemo ? `[償却 ${i + 1}/${depMonths}回] ${baseMemo}` : `[償却 ${i + 1}/${depMonths}回]`,
          fee: 0,
          is_deferred: false,
          exclude_from_balance: true,
          exclude_from_budget: false,
          budget_amount: depBaseAmount,
          is_planned: false,
          auto_delete_date: null,
          tags: depTags
        });
      }
      await addTransactions(extraTransactions);
    }

    navigateAfterAction();
  };

  const handleCancel = () => {
    navigateAfterAction();
  };

  const handleDelete = () => {
    if (!editingTransaction) return;

    Alert.alert('確認', 'この取引を削除しますか？', [
      { text: 'キャンセル', style: 'cancel' },
      {
        text: '削除',
        style: 'destructive',
        onPress: async () => {
          await deleteTransaction(editingTransaction.id);
          navigateAfterAction();
        }
      }
    ]);
  };

  const handleAddCategory = async () => {
    if (!newCategoryLabel.trim() || !selectedMajorId) return;

    setIsAddingCategory(true);
    try {
      const newId = `custom_${Date.now()}`;
      await addMinorCategory({
        id: newId,
        parent_id: selectedMajorId,
        label: newCategoryLabel.trim(),
        displayOrder: (selectedMajor?.subCategories.length || 0) + 1
      });
      setValue('category_id', newId);
      setNewCategoryLabel('');
      setIsNewCategoryModalVisible(false);
    } catch (error) {
      Alert.alert('エラー', 'カテゴリの追加に失敗しました');
    } finally {
      setIsAddingCategory(false);
    }
  };

  const handleAddMajorCategory = async () => {
    if (!newMajorLabel.trim()) return;

    setIsAddingCategory(true);
    try {
      const newId = `major_${Date.now()}`;
      await addMajorCategory({
        id: newId,
        label: newMajorLabel.trim(),
        icon: 'others',
        color: newMajorColor,
        type: transactionType as 'expense' | 'income',
        displayOrder: currentMajorCategories.length
      });
      setSelectedMajorId(newId);
      setNewMajorLabel('');
      setIsNewMajorModalVisible(false);
    } catch (error) {
      Alert.alert('エラー', '大カテゴリの追加に失敗しました');
    } finally {
      setIsAddingCategory(false);
    }
  };

  const amountAccessoryID = 'amountDoneButton';
  const payeeAccessoryID = 'payeeDoneButton';
  const memoAccessoryID = 'memoDoneButton';

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}
      >
        <ScrollView style={{ flex: 1, padding: 16, paddingTop: 24 }} showsVerticalScrollIndicator={false}>
          {/* CSV Import Section */}
          {!editingTransaction && accounts.some(acc => acc.cardType && acc.cardType !== 'none') && (
            <View style={{ marginBottom: 24 }}>
              <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.textMuted, marginBottom: 12, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 1 }}>
                CSVからインポート
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {accounts.filter(acc => acc.cardType && acc.cardType !== 'none').map((account) => (
                  <TouchableOpacity
                    key={`csv-${account.id}`}
                    onPress={() => handleCsvImport(account.id, account.cardType)}
                    disabled={isImporting}
                    style={{
                      flex: 1,
                      minWidth: '45%',
                      backgroundColor: colors.card,
                      padding: 16,
                      borderRadius: 20,
                      flexDirection: 'row',
                      alignItems: 'center',
                      borderWidth: 1,
                      borderColor: colors.border,
                      opacity: isImporting ? 0.6 : 1
                    }}
                  >
                    <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.primarySub, alignItems: 'center', justifyContent: 'center' }}>
                      <FileUp size={18} color={colors.primary} />
                    </View>
                    <View style={{ marginLeft: 12, flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.text }} numberOfLines={1}>{account.name}</Text>
                      <Text style={{ fontSize: 10, color: colors.textMuted }}>{account.cardType === 'jp_bank' ? 'JP BANK' : account.cardType === 'paypay' ? 'PayPay' : 'JCB'}</Text>
                    </View>
                    {account.loginUrl && (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(account.loginUrl!)}
                        style={{ padding: 8, backgroundColor: colors.inputBg, borderRadius: 10 }}
                      >
                        <ExternalLink size={16} color={colors.primary} />
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          <View style={{ backgroundColor: colors.card, padding: 24, borderRadius: 24, marginBottom: 24, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 2, elevation: 2 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text }}>
                  {editingTransaction ? '取引を編集' : '新規入力'}
                </Text>
              </View>
              {editingTransaction && (
                <TouchableOpacity
                  onPress={handleDelete}
                  hitSlop={{ top: 40, bottom: 10, left: 20, right: 20 }}
                >
                  <Trash2 size={22} color={colors.danger} />
                </TouchableOpacity>
              )}
            </View>

            <View style={{ flexDirection: 'row', backgroundColor: isDark ? '#334155' : '#f1f5f9', padding: 4, borderRadius: 16, marginBottom: 32 }}>
              <TouchableOpacity
                onPress={() => toggleType('expense')}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 12, backgroundColor: transactionType === 'expense' ? (isDark ? '#475569' : 'white') : 'transparent' }}
              >
                <ArrowDownCircle size={18} color={transactionType === 'expense' ? colors.expense : colors.textMuted} />
                <Text style={{ marginLeft: 8, fontWeight: 'bold', color: transactionType === 'expense' ? colors.text : colors.textMuted }}>支出</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => toggleType('income')}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 12, backgroundColor: transactionType === 'income' ? (isDark ? '#475569' : 'white') : 'transparent' }}
              >
                <ArrowUpCircle size={18} color={transactionType === 'income' ? colors.income : colors.textMuted} />
                <Text style={{ marginLeft: 8, fontWeight: 'bold', color: transactionType === 'income' ? colors.text : colors.textMuted }}>収入</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => toggleType('transfer')}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 12, backgroundColor: transactionType === 'transfer' ? (isDark ? '#475569' : 'white') : 'transparent' }}
              >
                <ExternalLink size={18} color={transactionType === 'transfer' ? colors.primary : colors.textMuted} />
                <Text style={{ marginLeft: 8, fontWeight: 'bold', color: transactionType === 'transfer' ? colors.text : colors.textMuted }}>振替</Text>
              </TouchableOpacity>
            </View>

            <Text style={{ color: colors.textMuted, marginBottom: 8, fontWeight: '500' }}>金額</Text>
            <Controller
              control={control}
              name="amount"
              render={({ field: { onChange, value } }) => (
                <View>
                  <TextInput
                    style={{ fontSize: 36, fontWeight: 'bold', color: colors.text, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 8 }}
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                    inputAccessoryViewID={amountAccessoryID}
                    onChangeText={onChange}
                    value={value || ''}
                  />
                  {errors.amount && (
                    <Text style={{ color: colors.danger, fontSize: 14, marginTop: 4 }}>{errors.amount.message}</Text>
                  )}
                </View>
              )}
            />

            {transactionType === 'transfer' && (
              <>
                <Text style={{ color: colors.textMuted, marginTop: 16, marginBottom: 8, fontWeight: '500' }}>手数料（任意）</Text>
                <Controller
                  control={control}
                  name="fee"
                  render={({ field: { onChange, value } }) => (
                    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.inputBg, padding: 16, borderRadius: 12 }}>
                      <Text style={{ fontSize: 18, color: colors.textMuted }}>¥</Text>
                      <TextInput
                        style={{ marginLeft: 8, flex: 1, fontSize: 18, color: colors.text }}
                        placeholder="0"
                        placeholderTextColor={colors.textMuted}
                        keyboardType="numeric"
                        onChangeText={onChange}
                        value={value || ''}
                      />
                    </View>
                  )}
                />
              </>
            )}

            {transactionType !== 'transfer' && (
              <>
                <Text style={{ color: colors.textMuted, marginTop: 24, marginBottom: 12, fontWeight: '500' }}>大カテゴリ</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {currentMajorCategories.map((major) => {
                    const IconComp = CATEGORY_ICONS[major.icon] || CircleEllipsis;
                    const isSelected = selectedMajorId === major.id;
                    return (
                      <TouchableOpacity
                        key={major.id}
                        onPress={() => {
                          setSelectedMajorId(major.id);
                          if (selectedMinorId && !major.subCategories.some(s => s.id === selectedMinorId)) {
                            setValue('category_id', '');
                          }
                        }}
                        style={{
                          padding: 12, borderRadius: 16, alignItems: 'center', marginRight: 10, minWidth: 80,
                          backgroundColor: isSelected ? colors.primarySub : colors.inputBg,
                          borderWidth: 2, borderColor: isSelected ? colors.primary : 'transparent'
                        }}
                      >
                        <IconComp size={24} color={isSelected ? colors.primary : major.color} />
                        <Text style={{ fontSize: 12, marginTop: 4, fontWeight: isSelected ? 'bold' : '500', color: isSelected ? (isDark ? '#a5b4fc' : colors.primary) : colors.textMuted }}>
                          {major.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}

                  {/* 大カテゴリ追加ボタン */}
                  <TouchableOpacity
                    onPress={() => setIsNewMajorModalVisible(true)}
                    style={{
                      padding: 12, borderRadius: 16, alignItems: 'center', marginRight: 10, minWidth: 80,
                      backgroundColor: colors.inputBg,
                      borderWidth: 2, borderColor: 'transparent'
                    }}
                  >
                    <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: isDark ? '#334155' : '#e2e8f0', alignItems: 'center', justifyContent: 'center' }}>
                      <Plus size={16} color={colors.textMuted} />
                    </View>
                    <Text style={{ fontSize: 12, marginTop: 4, fontWeight: '500', color: colors.textMuted }}>
                      追加
                    </Text>
                  </TouchableOpacity>
                </ScrollView>

                {selectedMajor ? (
                  <View style={{ marginTop: 8 }}>
                    <Text style={{ color: colors.textMuted, marginBottom: 12, fontWeight: '500' }}>小カテゴリ（{selectedMajor.label}）</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                      {selectedMajor.subCategories.map((minor) => {
                        const isSelected = selectedMinorId === minor.id;
                        return (
                          <TouchableOpacity
                            key={minor.id}
                            onPress={() => setValue('category_id', minor.id)}
                            style={{
                              paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, marginRight: 8, marginBottom: 8,
                              backgroundColor: isSelected ? selectedMajor.color : (isDark ? '#334155' : '#f1f5f9'),
                              borderWidth: 1, borderColor: isSelected ? selectedMajor.color : colors.border
                            }}
                          >
                            <Text style={{ fontSize: 13, fontWeight: '500', color: isSelected ? 'white' : colors.text }}>
                              {minor.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}

                      {/* カテゴリ追加ボタン */}
                      <TouchableOpacity
                        onPress={() => setIsNewCategoryModalVisible(true)}
                        style={{
                          paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, marginRight: 8, marginBottom: 8,
                          backgroundColor: isDark ? '#1e293b' : '#e2e8f0',
                          borderWidth: 1, borderColor: colors.border,
                          flexDirection: 'row', alignItems: 'center'
                        }}
                      >
                        <Plus size={14} color={colors.textMuted} />
                        <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.textMuted, marginLeft: 4 }}>
                          追加
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View style={{ padding: 20, alignItems: 'center', backgroundColor: colors.inputBg, borderRadius: 16, marginTop: 8 }}>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>大カテゴリを選択してください</Text>
                  </View>
                )}
                {errors.category_id && (
                  <Text style={{ color: colors.danger, fontSize: 14, marginTop: 4 }}>カテゴリを選択してください</Text>
                )}
              </>
            )}

            <Text style={{ color: colors.textMuted, marginTop: 16, marginBottom: 12, fontWeight: '500' }}>{transactionType === 'transfer' ? '振替元アカウント' : 'アカウント'}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {accounts.filter(acc => !acc.isHidden || acc.id === selectedAccountId).map((account) => {
                const isAccSelected = selectedAccountId === account.id;
                return (
                  <TouchableOpacity
                    key={account.id}
                    onPress={() => {
                      setValue('account_id', account.id);
                      if (transactionType === 'transfer' && selectedToAccountId === account.id) {
                        setValue('to_account_id', '');
                      }
                    }}
                    style={{
                      flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, marginRight: 8, marginBottom: 8,
                      backgroundColor: isAccSelected ? colors.primarySub : colors.inputBg,
                      borderWidth: 2, borderColor: isAccSelected ? colors.primary : 'transparent'
                    }}
                  >
                    {(() => {
                      let Icon = Wallet;
                      if (account.type === 'bank') Icon = Building2;
                      if (account.type === 'card') Icon = CreditCard;
                      if (account.type === 'emoney') Icon = Smartphone;
                      return <Icon size={16} color={isAccSelected ? colors.primary : colors.textMuted} />;
                    })()}
                    <Text style={{ marginLeft: 8, fontWeight: '500', color: isAccSelected ? (isDark ? '#a5b4fc' : '#475569') : colors.textMuted }}>
                      {account.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {transactionType === 'transfer' && (
              <>
                <Text style={{ color: colors.textMuted, marginTop: 16, marginBottom: 12, fontWeight: '500' }}>振替先アカウント</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {accounts.filter(a => a.id !== selectedAccountId && (!a.isHidden || a.id === selectedToAccountId)).map((account) => {
                    const isAccSelected = selectedToAccountId === account.id;
                    return (
                      <TouchableOpacity
                        key={`to-${account.id}`}
                        onPress={() => setValue('to_account_id', account.id)}
                        style={{
                          flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, marginRight: 8, marginBottom: 8,
                          backgroundColor: isAccSelected ? colors.primarySub : colors.inputBg,
                          borderWidth: 2, borderColor: isAccSelected ? colors.primary : 'transparent'
                        }}
                      >
                        {(() => {
                          let Icon = Wallet;
                          if (account.type === 'bank') Icon = Building2;
                          if (account.type === 'card') Icon = CreditCard;
                          if (account.type === 'emoney') Icon = Smartphone;
                          return <Icon size={16} color={isAccSelected ? colors.primary : colors.textMuted} />;
                        })()}
                        <Text style={{ marginLeft: 8, fontWeight: '500', color: isAccSelected ? (isDark ? '#a5b4fc' : '#475569') : colors.textMuted }}>
                          {account.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {errors.to_account_id && (
                  <Text style={{ color: colors.danger, fontSize: 14, marginTop: 4 }}>振替先を選択してください</Text>
                )}
              </>
            )}

            <Text style={{ color: colors.textMuted, marginTop: 24, marginBottom: 8, fontWeight: '500' }}>日付</Text>
            <TouchableOpacity
              onPress={() => setShowDatePicker(!showDatePicker)}
              style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.inputBg, padding: 16, borderRadius: 12 }}
            >
              <Calendar size={20} color={colors.textMuted} />
              <Text style={{ marginLeft: 12, fontSize: 18, color: colors.text }}>
                {selectedDate.toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })}
              </Text>
            </TouchableOpacity>
            {showDatePicker && (
              <View>
                {Platform.OS === 'ios' && (
                  <TouchableOpacity onPress={() => setShowDatePicker(false)} style={{ alignItems: 'flex-end', padding: 8 }}>
                    <Text style={{ color: colors.primary, fontWeight: 'bold' }}>完了</Text>
                  </TouchableOpacity>
                )}
                <DateTimePicker
                  value={selectedDate}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  locale="ja-JP"
                  themeVariant={isDark ? 'dark' : 'light'}
                  onChange={(event, date) => {
                    if (Platform.OS === 'android') setShowDatePicker(false);
                    if (date) {
                      setValue('date', date);
                    }
                  }}
                />
              </View>
            )}

            {transactionType !== 'transfer' && (
              <>
                <Text style={{ color: colors.textMuted, marginTop: 24, marginBottom: 8, fontWeight: '500' }}>支払先・振込元（任意）</Text>
                <Controller
                  control={control}
                  name="payee"
                  render={({ field: { onChange, value } }) => (
                    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.inputBg, padding: 16, borderRadius: 12 }}>
                      <Store size={20} color={colors.textMuted} />
                      <TextInput
                        style={{ marginLeft: 12, flex: 1, fontSize: 18, color: colors.text }}
                        placeholder={transactionType === 'expense' ? "例: コンビニ、スーパー" : "例: 会社、〇〇さん"}
                        placeholderTextColor={colors.textMuted}
                        inputAccessoryViewID={payeeAccessoryID}
                        onChangeText={onChange}
                        value={value || ''}
                      />
                    </View>
                  )}
                />

                <Controller
                  control={control}
                  name="ignore_learning"
                  render={({ field: { onChange, value } }) => (
                    <View style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: colors.inputBg,
                      padding: 12,
                      borderRadius: 12,
                      marginTop: 8
                    }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                        <ZapOff size={16} color={value ? colors.primary : colors.textMuted} />
                        <View style={{ marginLeft: 12, flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: 'bold', color: value ? colors.primary : colors.text }}>
                            カテゴリの自動学習を除外
                          </Text>
                          <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 2 }}>
                            この支払先のカテゴリ対応を記録しません
                          </Text>
                        </View>
                      </View>
                      <Switch
                        value={value}
                        onValueChange={onChange}
                        trackColor={{ false: isDark ? '#334155' : '#e2e8f0', true: colors.primary + '80' }}
                        thumbColor={value ? colors.primary : '#f4f3f4'}
                        ios_backgroundColor={isDark ? '#334155' : '#e2e8f0'}
                      />
                    </View>
                  )}
                />

                {isCardAccount && transactionType === 'expense' && (
                  <Controller
                    control={control}
                    name="is_deferred"
                    render={({ field: { onChange, value } }) => (
                      <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        backgroundColor: colors.inputBg,
                        padding: 12,
                        borderRadius: 12,
                        marginTop: 8
                      }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                          <Clock3 size={16} color={value ? colors.primary : colors.textMuted} />
                          <View style={{ marginLeft: 12, flex: 1 }}>
                            <Text style={{ fontSize: 13, fontWeight: 'bold', color: value ? colors.primary : colors.text }}>
                              引き落としを翌月に繰り越す
                            </Text>
                            <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 2 }}>
                              ETC等の請求タイミングがずれる支払いに使用します
                            </Text>
                          </View>
                        </View>
                        <Switch
                          value={value}
                          onValueChange={onChange}
                          trackColor={{ false: isDark ? '#334155' : '#e2e8f0', true: colors.primary + '80' }}
                          thumbColor={value ? colors.primary : '#f4f3f4'}
                          ios_backgroundColor={isDark ? '#334155' : '#e2e8f0'}
                        />
                      </View>
                    )}
                  />
                )}

                <Controller
                  control={control}
                  name="exclude_from_balance"
                  render={({ field: { onChange, value } }) => (
                    <View style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: colors.inputBg,
                      padding: 12,
                      borderRadius: 12,
                      marginTop: 8
                    }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                        <Coins size={16} color={value ? colors.primary : colors.textMuted} />
                        <View style={{ marginLeft: 12, flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: 'bold', color: value ? colors.primary : colors.text }}>
                            残高の計算から除外する
                          </Text>
                          <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 2 }}>
                            この取引を口座の残高計算（集計）に含めません
                          </Text>
                        </View>
                      </View>
                      <Switch
                        value={value}
                        onValueChange={onChange}
                        trackColor={{ false: isDark ? '#334155' : '#e2e8f0', true: colors.primary + '80' }}
                        thumbColor={value ? colors.primary : '#f4f3f4'}
                        ios_backgroundColor={isDark ? '#334155' : '#e2e8f0'}
                      />
                    </View>
                  )}
                />

                {/* 予算設定セクション */}
                <View style={{
                  backgroundColor: colors.inputBg,
                  padding: 12,
                  borderRadius: 12,
                  marginTop: 8
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                      <Coins size={16} color={budgetMode !== 'full' ? colors.primary : colors.textMuted} />
                      <View style={{ marginLeft: 10 }}>
                        <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.text }}>
                          予算への反映
                        </Text>
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', backgroundColor: isDark ? '#1e293b' : '#e2e8f0', borderRadius: 8, padding: 2 }}>
                      <TouchableOpacity
                        onPress={() => {
                          setBudgetMode('full');
                          setValue('exclude_from_budget', false);
                          setValue('budget_amount', '');
                        }}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: budgetMode === 'full' ? colors.primary : 'transparent'
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: 'bold', color: budgetMode === 'full' ? '#fff' : colors.textMuted }}>
                          全額
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          setBudgetMode('custom');
                          setValue('exclude_from_budget', false);
                          if (!watch('budget_amount') && watchAmount) {
                            setValue('budget_amount', watchAmount);
                          }
                        }}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: budgetMode === 'custom' ? colors.primary : 'transparent'
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: 'bold', color: budgetMode === 'custom' ? '#fff' : colors.textMuted }}>
                          一部指定
                        </Text>
                      </TouchableOpacity>
                      {transactionType === 'expense' && (
                        <TouchableOpacity
                          onPress={() => {
                            setBudgetMode('depreciation');
                            setValue('exclude_from_budget', false);
                            setValue('budget_amount', '');
                          }}
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: budgetMode === 'depreciation' ? colors.primary : 'transparent'
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: 'bold', color: budgetMode === 'depreciation' ? '#fff' : colors.textMuted }}>
                            償却
                          </Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => {
                          setBudgetMode('exclude');
                          setValue('exclude_from_budget', true);
                          setValue('budget_amount', '');
                        }}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: budgetMode === 'exclude' ? (isDark ? '#ef4444' : '#dc2626') : 'transparent'
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: 'bold', color: budgetMode === 'exclude' ? '#fff' : colors.textMuted }}>
                          除外
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {budgetMode === 'depreciation' && transactionType === 'expense' && (() => {
                    const months = Math.min(120, Math.max(2, parseInt(depreciationMonths, 10) || 2));
                    const total = Math.abs(Number(watchAmount) || 0);
                    const base = Math.floor(total / months);
                    const rem = total - base * months;
                    const first = base + rem;
                    return (
                      <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.text }}>
                            分割回数（月数）
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 4 }}>
                            {['3', '6', '12', '24', '36'].map(m => (
                              <TouchableOpacity
                                key={m}
                                onPress={() => setDepreciationMonths(m)}
                                style={{
                                  backgroundColor: depreciationMonths === m ? colors.primary : (isDark ? '#334155' : '#e2e8f0'),
                                  paddingHorizontal: 7,
                                  paddingVertical: 3,
                                  borderRadius: 6
                                }}
                              >
                                <Text style={{ fontSize: 10, color: depreciationMonths === m ? '#fff' : colors.text, fontWeight: '600' }}>{m}回</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </View>
                        <View style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: colors.card,
                          borderWidth: 1,
                          borderColor: colors.border,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 6
                        }}>
                          <TextInput
                            value={depreciationMonths}
                            onChangeText={(t) => setDepreciationMonths(t.replace(/[^0-9]/g, ''))}
                            keyboardType="numeric"
                            placeholder="12"
                            placeholderTextColor={colors.textMuted}
                            style={{
                              flex: 1,
                              fontSize: 14,
                              fontWeight: 'bold',
                              color: colors.text,
                              padding: 0
                            }}
                          />
                          <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.textMuted, marginLeft: 6 }}>ヶ月</Text>
                        </View>
                        {total > 0 && (
                          <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '600', marginTop: 6 }}>
                            今月: ¥{first.toLocaleString()} / 翌月以降: ¥{base.toLocaleString()} × {months - 1}回
                          </Text>
                        )}
                        <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 3 }}>
                          ※2回目以降は残高計算から除外され、各月の予算のみに計上されます
                        </Text>
                      </View>
                    );
                  })()}
                  {budgetMode === 'custom' && (
                    <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.text }}>
                          予算に含める金額
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <TouchableOpacity
                            onPress={() => {
                              const total = Number(watchAmount) || 0;
                              setValue('budget_amount', Math.round(total / 2).toString());
                            }}
                            style={{
                              backgroundColor: isDark ? '#334155' : '#e2e8f0',
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 6
                            }}
                          >
                            <Text style={{ fontSize: 10, color: colors.text, fontWeight: '600' }}>半額 (50%)</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => {
                              setValue('budget_amount', watchAmount || '');
                            }}
                            style={{
                              backgroundColor: isDark ? '#334155' : '#e2e8f0',
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 6
                            }}
                          >
                            <Text style={{ fontSize: 10, color: colors.text, fontWeight: '600' }}>全額</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                      <Controller
                        control={control}
                        name="budget_amount"
                        render={({ field: { onChange, value } }) => (
                          <View style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: colors.card,
                            borderWidth: 1,
                            borderColor: colors.border,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 6
                          }}>
                            <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.textMuted, marginRight: 6 }}>¥</Text>
                            <TextInput
                              value={value || ''}
                              onChangeText={onChange}
                              keyboardType="numeric"
                              placeholder={watchAmount ? Number(watchAmount).toLocaleString() : '0'}
                              placeholderTextColor={colors.textMuted}
                              style={{
                                flex: 1,
                                fontSize: 14,
                                fontWeight: 'bold',
                                color: colors.text,
                                padding: 0
                              }}
                            />
                          </View>
                        )}
                      />
                    </View>
                  )}

                  <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 6 }}>
                    {budgetMode === 'full' && `※ 取引金額${watchAmount ? ` (¥${Number(watchAmount).toLocaleString()}) ` : ''}全額を予算計算に含めます`}
                    {budgetMode === 'custom' && '※ 収支・残高は取引金額で計上され、予算の進捗のみ指定した金額で計上されます'}
                    {budgetMode === 'exclude' && '※ 収支・残高には含めますが、予算管理・進捗から除外します'}
                  </Text>
                </View>

                <Controller
                  control={control}
                  name="is_planned"
                  render={({ field: { onChange, value } }) => (
                    <View style={{
                      backgroundColor: colors.inputBg,
                      borderRadius: 12,
                      marginTop: 8,
                      overflow: 'hidden'
                    }}>
                      <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: 12,
                      }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                          <Clock3 size={16} color={value ? colors.primary : colors.textMuted} />
                          <View style={{ marginLeft: 12, flex: 1 }}>
                            <Text style={{ fontSize: 13, fontWeight: 'bold', color: value ? colors.primary : colors.text }}>
                              先入れ（予定取引）として登録
                            </Text>
                            <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 2 }}>
                              取引日を迎えると起動時に自動削除の確認が表示されます
                            </Text>
                          </View>
                        </View>
                        <Switch
                          value={value}
                          onValueChange={onChange}
                          trackColor={{ false: isDark ? '#334155' : '#e2e8f0', true: colors.primary + '80' }}
                          thumbColor={value ? colors.primary : '#f4f3f4'}
                          ios_backgroundColor={isDark ? '#334155' : '#e2e8f0'}
                        />
                      </View>
                    </View>
                  )}
                />
              </>
            )}

            <Text style={{ color: colors.textMuted, marginTop: 8, marginBottom: 8, fontWeight: '500' }}>メモ（任意）</Text>
            <Controller
              control={control}
              name="memo"
              render={({ field: { onChange, value } }) => (
                <TextInput
                  style={{ backgroundColor: colors.inputBg, padding: 16, borderRadius: 12, fontSize: 18, color: colors.text, textAlignVertical: 'top', minHeight: 100 }}
                  placeholder="備考など"
                  placeholderTextColor={colors.textMuted}
                  inputAccessoryViewID={memoAccessoryID}
                  onChangeText={onChange}
                  value={value || ''}
                  multiline
                />
              )}
            />

            {/* タグ入力セクション */}
            <Text style={{ color: colors.textMuted, marginTop: 24, marginBottom: 8, fontWeight: '500' }}>タグ（任意）</Text>
            <Controller
              control={control}
              name="tags"
              render={({ field: { onChange, value = [] } }) => {
                const currentTags: string[] = value || [];

                const addTag = (text: string) => {
                  const trimmed = text.trim().replace(/^#/, '');
                  if (trimmed && !currentTags.includes(trimmed)) {
                    onChange([...currentTags, trimmed]);
                  }
                  setTagInput('');
                };

                const removeTag = (tagToRemove: string) => {
                  onChange(currentTags.filter(t => t !== tagToRemove));
                };

                const allExistingTags = Array.from(
                  new Set(
                    transactions.flatMap(t => t.tags || [])
                  )
                );

                return (
                  <View>
                    <View style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: colors.inputBg,
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      borderRadius: 12
                    }}>
                      <Tag size={20} color={colors.textMuted} />
                      <TextInput
                        style={{ marginLeft: 12, flex: 1, fontSize: 16, color: colors.text, paddingVertical: 8 }}
                        placeholder="タグを入力 (例: 旅行, 立替)"
                        placeholderTextColor={colors.textMuted}
                        value={tagInput}
                        onChangeText={setTagInput}
                        onSubmitEditing={() => addTag(tagInput)}
                        returnKeyType="done"
                      />
                      {tagInput.trim().length > 0 && (
                        <TouchableOpacity
                          onPress={() => addTag(tagInput)}
                          style={{
                            backgroundColor: colors.primary,
                            paddingHorizontal: 12,
                            paddingVertical: 6,
                            borderRadius: 8
                          }}
                        >
                          <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 12 }}>追加</Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {currentTags.length > 0 && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                        {currentTags.map(tag => (
                          <TouchableOpacity
                            key={tag}
                            onPress={() => removeTag(tag)}
                            activeOpacity={0.7}
                            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              backgroundColor: colors.primarySub,
                              paddingHorizontal: 12,
                              paddingVertical: 6,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: colors.primary + '40'
                            }}
                          >
                            <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.primary }}>
                              #{tag}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {allExistingTags.length > 0 && (
                      <View style={{ marginTop: 10 }}>
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 6 }}>既存のタグから選択:</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                          {allExistingTags.map(tag => {
                            const isSelected = currentTags.includes(tag);
                            return (
                              <TouchableOpacity
                                key={tag}
                                onPress={() => (isSelected ? removeTag(tag) : addTag(tag))}
                                activeOpacity={0.7}
                                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                                style={{
                                  backgroundColor: isSelected
                                    ? colors.primarySub
                                    : isDark ? '#334155' : '#e2e8f0',
                                  borderColor: isSelected ? colors.primary + '60' : 'transparent',
                                  borderWidth: isSelected ? 1 : 0,
                                  paddingHorizontal: 10,
                                  paddingVertical: 4,
                                  borderRadius: 12
                                }}
                              >
                                <Text style={{
                                  fontSize: 11,
                                  color: isSelected ? colors.primary : colors.text,
                                  fontWeight: isSelected ? '700' : '500'
                                }}>
                                  {isSelected ? `✓ #${tag}` : `+ #${tag}`}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </View>
                    )}
                  </View>
                );
              }}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={{ padding: 16, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border, paddingBottom: 32 }}>
        <TouchableOpacity
          onPress={handleSubmit(onSubmit)}
          style={{
            padding: 20, borderRadius: 16, alignItems: 'center',
            backgroundColor: transactionType === 'expense' ? colors.primary : (transactionType === 'income' ? colors.income : colors.primary)
          }}
        >
          <Text style={{ color: 'white', fontSize: 20, fontWeight: 'bold' }}>
            {editingTransaction ? '更新を保存する' : '取引を保存する'}
          </Text>
        </TouchableOpacity>
      </View>

      {Platform.OS === 'ios' && (
        <>
          <InputAccessoryView nativeID={amountAccessoryID}>
            <View style={{ backgroundColor: isDark ? '#1e293b' : '#f1f5f9', padding: 8, alignItems: 'flex-end', borderTopWidth: 1, borderTopColor: colors.border }}>
              <TouchableOpacity onPress={() => Keyboard.dismiss()}>
                <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: 18, paddingHorizontal: 16 }}>完了</Text>
              </TouchableOpacity>
            </View>
          </InputAccessoryView>
          <InputAccessoryView nativeID={payeeAccessoryID}>
            <View style={{ backgroundColor: isDark ? '#1e293b' : '#f1f5f9', padding: 8, alignItems: 'flex-end', borderTopWidth: 1, borderTopColor: colors.border }}>
              <TouchableOpacity onPress={() => Keyboard.dismiss()}>
                <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: 18, paddingHorizontal: 16 }}>完了</Text>
              </TouchableOpacity>
            </View>
          </InputAccessoryView>
          <InputAccessoryView nativeID={memoAccessoryID}>
            <View style={{ backgroundColor: isDark ? '#1e293b' : '#f1f5f9', padding: 8, alignItems: 'flex-end', borderTopWidth: 1, borderTopColor: colors.border }}>
              <TouchableOpacity onPress={() => Keyboard.dismiss()}>
                <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: 18, paddingHorizontal: 16 }}>完了</Text>
              </TouchableOpacity>
            </View>
          </InputAccessoryView>
        </>
      )}

      {/* 新規カテゴリ追加モーダル */}
      <Modal
        visible={isNewCategoryModalVisible}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setIsNewCategoryModalVisible(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ width: '100%', maxWidth: 400 }}
          >
            <View style={{ backgroundColor: colors.card, borderRadius: 24, padding: 24, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.3, shadowRadius: 20, elevation: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text }}>新しいカテゴリを追加</Text>
                <TouchableOpacity onPress={() => setIsNewCategoryModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <X size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: 12 }}>
                「{selectedMajor?.label}」に新しい項目を追加します
              </Text>

              <TextInput
                autoFocus
                style={{ backgroundColor: colors.inputBg, padding: 16, borderRadius: 12, fontSize: 18, color: colors.text, marginBottom: 20, borderWidth: 1, borderColor: colors.border }}
                placeholder="カテゴリ名（例: ランチ、おやつ）"
                placeholderTextColor={colors.textMuted}
                value={newCategoryLabel}
                onChangeText={setNewCategoryLabel}
                returnKeyType="done"
                onSubmitEditing={handleAddCategory}
              />

              <View style={{ flexDirection: 'row', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => setIsNewCategoryModalVisible(false)}
                  style={{ flex: 1, padding: 16, borderRadius: 12, alignItems: 'center', backgroundColor: colors.inputBg }}
                >
                  <Text style={{ color: colors.textMuted, fontWeight: 'bold' }}>キャンセル</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleAddCategory}
                  disabled={!newCategoryLabel.trim() || isAddingCategory}
                  style={{ flex: 2, padding: 16, borderRadius: 12, alignItems: 'center', backgroundColor: colors.primary, opacity: (!newCategoryLabel.trim() || isAddingCategory) ? 0.6 : 1 }}
                >
                  <Text style={{ color: 'white', fontWeight: 'bold' }}>追加して選択</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* 新規大カテゴリ追加モーダル */}
      <Modal
        visible={isNewMajorModalVisible}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setIsNewMajorModalVisible(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ width: '100%', maxWidth: 400 }}
          >
            <View style={{ backgroundColor: colors.card, borderRadius: 24, padding: 24, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.3, shadowRadius: 20, elevation: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text }}>新しい大カテゴリを追加</Text>
                <TouchableOpacity onPress={() => setIsNewMajorModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <X size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: 12 }}>
                {transactionType === 'expense' ? '支出' : '収入'}の大カテゴリを作成します
              </Text>

              <TextInput
                autoFocus
                style={{ backgroundColor: colors.inputBg, padding: 16, borderRadius: 12, fontSize: 18, color: colors.text, marginBottom: 20, borderWidth: 1, borderColor: colors.border }}
                placeholder="大カテゴリ名（例: 食費、趣味）"
                placeholderTextColor={colors.textMuted}
                value={newMajorLabel}
                onChangeText={setNewMajorLabel}
                returnKeyType="done"
                onSubmitEditing={handleAddMajorCategory}
              />

              <Text style={{ color: colors.textMuted, marginBottom: 12, fontSize: 13 }}>カラー</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 24 }}>
                {[
                  '#f97316', '#06b6d4', '#ec4899', '#84cc16', '#a855f7',
                  '#ef4444', '#10b981', '#f59e0b', '#64748b', '#6366f1',
                  '#3b82f6', '#facc15',
                ].map((color) => {
                  const isSelected = newMajorColor === color;
                  return (
                    <TouchableOpacity
                      key={color}
                      onPress={() => setNewMajorColor(color)}
                      style={{
                        width: 32, height: 32, borderRadius: 16,
                        backgroundColor: color,
                        marginRight: 10,
                        borderWidth: 2, borderColor: isSelected ? colors.text : 'transparent',
                        justifyContent: 'center',
                        alignItems: 'center'
                      }}
                    >
                      {isSelected && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: 'white' }} />}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={{ flexDirection: 'row', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => setIsNewMajorModalVisible(false)}
                  style={{ flex: 1, padding: 16, borderRadius: 12, alignItems: 'center', backgroundColor: colors.inputBg }}
                >
                  <Text style={{ color: colors.textMuted, fontWeight: 'bold' }}>キャンセル</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleAddMajorCategory}
                  disabled={!newMajorLabel.trim() || isAddingCategory}
                  style={{ flex: 2, padding: 16, borderRadius: 12, alignItems: 'center', backgroundColor: colors.primary, opacity: (!newMajorLabel.trim() || isAddingCategory) ? 0.6 : 1 }}
                >
                  <Text style={{ color: 'white', fontWeight: 'bold' }}>追加して選択</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
      {/* 口座紐付けモーダル */}
      <Modal visible={isMappingModalVisible} animationType="slide" transparent>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.background, borderTopLeftRadius: 32, borderTopRightRadius: 32, height: '70%', padding: 24 }}>
            <View style={{ width: 40, height: 4, backgroundColor: colors.border, borderRadius: 2, alignSelf: 'center', marginBottom: 20 }} />

            <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text, marginBottom: 8 }}>口座の紐付け設定</Text>
            <Text style={{ fontSize: 14, color: colors.textMuted, marginBottom: 24 }}>PayPayチャージ等の元口座をアプリ内の口座と紐付けてください。</Text>

            <ScrollView style={{ flex: 1 }}>
              {missingAccountMappings.map(extAcc => (
                <View key={extAcc} style={{ marginBottom: 16, backgroundColor: colors.card, padding: 16, borderRadius: 16 }}>
                  <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.text, marginBottom: 12 }}>CSV上の名前: {extAcc}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {accounts.filter(a => a.type === 'bank' || a.type === 'cash').map(acc => (
                        <TouchableOpacity
                          key={acc.id}
                          onPress={() => setLocalAccountMappings(prev => ({ ...prev, [extAcc]: acc.id }))}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: 12,
                            backgroundColor: localAccountMappings[extAcc] === acc.id ? colors.primary : colors.inputBg,
                            borderWidth: 1,
                            borderColor: localAccountMappings[extAcc] === acc.id ? colors.primary : colors.border
                          }}
                        >
                          <Text style={{ fontSize: 12, color: localAccountMappings[extAcc] === acc.id ? 'white' : colors.text }}>{acc.name}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              ))}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 12, paddingTop: 16 }}>
              <TouchableOpacity
                onPress={() => setIsMappingModalVisible(false)}
                style={{ flex: 1, padding: 16, borderRadius: 16, backgroundColor: colors.inputBg, alignItems: 'center' }}
              >
                <Text style={{ fontWeight: 'bold', color: colors.textMuted }}>キャンセル</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveMappingsAndImport}
                disabled={Object.keys(localAccountMappings).length < missingAccountMappings.length}
                style={{ flex: 2, padding: 16, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', opacity: Object.keys(localAccountMappings).length < missingAccountMappings.length ? 0.5 : 1 }}
              >
                <Text style={{ fontWeight: 'bold', color: 'white' }}>保存して取り込む</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 重複取引処理選択モーダル */}
      <Modal visible={isDuplicateModalVisible} animationType="slide" transparent>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.background, borderTopLeftRadius: 32, borderTopRightRadius: 32, height: '80%', padding: 24 }}>
            <View style={{ width: 40, height: 4, backgroundColor: colors.border, borderRadius: 2, alignSelf: 'center', marginBottom: 20 }} />

            <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text, marginBottom: 8 }}>取引のインポート確認</Text>
            <Text style={{ fontSize: 13, color: colors.textMuted, marginBottom: 16 }}>
              メールから自動インポートされた既存の取引と一致させる（置換）か、新規取引として追加するかを選択してください。
            </Text>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {duplicateCandidates.map((candidate) => {
                const csvTx = candidate.csvTx;
                const existingTx = candidate.existingTx;
                const dateLabel = new Date(csvTx.date).toLocaleDateString('ja-JP', { month: 'short', day: 'numeric' });

                return (
                  <View key={candidate.id} style={{ marginBottom: 16, backgroundColor: colors.card, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.border }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.textMuted }}>{dateLabel} の取引</Text>
                      <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text }}>
                        ¥{Math.abs(csvTx.amount).toLocaleString()}
                      </Text>
                    </View>

                    <View style={{ gap: 8, marginBottom: 16 }}>
                      {/* CSV Row */}
                      <View style={{ backgroundColor: colors.inputBg, padding: 10, borderRadius: 12 }}>
                        <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: 'bold' }}>CSVインポートデータ</Text>
                        <Text style={{ fontSize: 13, color: colors.text, marginTop: 2, fontWeight: 'bold' }} numberOfLines={1}>
                          {csvTx.payee}
                        </Text>
                      </View>

                      {/* Gmail Row */}
                      {existingTx ? (
                        <View style={{ backgroundColor: colors.inputBg, padding: 10, borderRadius: 12, borderLeftWidth: 3, borderLeftColor: colors.primary }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text style={{ fontSize: 11, color: colors.primary, fontWeight: 'bold' }}>置換するメール取り込みデータ</Text>
                            <TouchableOpacity
                              onPress={() => {
                                setActiveCandidateId(candidate.id);
                                setIsManualSelectModalVisible(true);
                              }}
                            >
                              <Text style={{ fontSize: 11, color: colors.primary, fontWeight: 'bold' }}>変更する</Text>
                            </TouchableOpacity>
                          </View>
                          <Text style={{ fontSize: 13, color: colors.text, marginTop: 2 }} numberOfLines={1}>
                            {existingTx.payee} (¥{Math.abs(existingTx.amount).toLocaleString()})
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                            <Text style={{ fontSize: 10, color: colors.textMuted }}>
                              カテゴリ: {(() => {
                                const parentId = majorCategories.find(maj => maj.subCategories.some(min => min.id === existingTx.category_id))?.id;
                                const parentLabel = majorCategories.find(maj => maj.id === parentId)?.label;
                                const minorLabel = majorCategories.find(maj => maj.subCategories.some(min => min.id === existingTx.category_id))?.subCategories.find(s => s.id === existingTx.category_id)?.label;
                                return parentLabel && minorLabel ? `${parentLabel} > ${minorLabel}` : '未設定';
                              })()}
                            </Text>
                            {existingTx.memo && existingTx.memo !== 'Gmail自動インポート' && existingTx.memo !== 'Gmail自動インポート(Mock)' && (
                              <Text style={{ fontSize: 10, color: colors.textMuted }} numberOfLines={1}>
                                メモ: {existingTx.memo}
                              </Text>
                            )}
                          </View>
                        </View>
                      ) : (
                        <View style={{ backgroundColor: colors.inputBg, padding: 10, borderRadius: 12, borderStyle: 'dashed', borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
                          <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: 8 }}>紐付く既存メール取引はありません（新規取引）</Text>
                          <TouchableOpacity
                            onPress={() => {
                              setActiveCandidateId(candidate.id);
                              setIsManualSelectModalVisible(true);
                            }}
                            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.primarySub }}
                          >
                            <Text style={{ fontSize: 11, color: colors.primary, fontWeight: 'bold' }}>置換先を手動で選択...</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>

                    {/* Selector */}
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <TouchableOpacity
                        disabled={!existingTx}
                        onPress={() => setDuplicateCandidates(prev => prev.map(c => c.id === candidate.id ? { ...c, resolution: 'replace' } : c))}
                        style={{
                          flex: 1,
                          paddingVertical: 10,
                          borderRadius: 12,
                          backgroundColor: candidate.resolution === 'replace' ? colors.primarySub : colors.inputBg,
                          borderWidth: 2,
                          borderColor: candidate.resolution === 'replace' ? colors.primary : 'transparent',
                          alignItems: 'center',
                          opacity: !existingTx ? 0.4 : 1
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: 'bold', color: candidate.resolution === 'replace' ? colors.primary : colors.textMuted }}>
                          既存を置換する
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setDuplicateCandidates(prev => prev.map(c => c.id === candidate.id ? { ...c, resolution: 'new' } : c))}
                        style={{
                          flex: 1,
                          paddingVertical: 10,
                          borderRadius: 12,
                          backgroundColor: candidate.resolution === 'new' ? colors.primarySub : colors.inputBg,
                          borderWidth: 2,
                          borderColor: candidate.resolution === 'new' ? colors.primary : 'transparent',
                          alignItems: 'center'
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: 'bold', color: candidate.resolution === 'new' ? colors.primary : colors.textMuted }}>
                          新規追加する
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 12, paddingTop: 16 }}>
              <TouchableOpacity
                onPress={() => {
                  setIsDuplicateModalVisible(false);
                  setPendingImportTransactions([]);
                  setDuplicateCandidates([]);
                  setPendingAccountId('');
                }}
                style={{ flex: 1, padding: 16, borderRadius: 16, backgroundColor: colors.inputBg, alignItems: 'center' }}
              >
                <Text style={{ fontWeight: 'bold', color: colors.textMuted }}>キャンセル</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveDuplicateResolutions}
                style={{ flex: 2, padding: 16, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center' }}
              >
                <Text style={{ fontWeight: 'bold', color: 'white' }}>インポートを実行</Text>
              </TouchableOpacity>
            </View>

            {isManualSelectModalVisible && (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end', zIndex: 999 }}>
                <View style={{ backgroundColor: colors.background, borderTopLeftRadius: 32, borderTopRightRadius: 32, height: '75%', padding: 24 }}>
                  <View style={{ width: 40, height: 4, backgroundColor: colors.border, borderRadius: 2, alignSelf: 'center', marginBottom: 20 }} />
                  
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text }}>置換する既存メール取引を選択</Text>
                    <TouchableOpacity onPress={() => setIsManualSelectModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <X size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>

                  <Text style={{ fontSize: 13, color: colors.textMuted, marginBottom: 20 }}>
                    インポートする取引と金額や日付が近い既存のメール取り込み取引が優先的に表示されています。
                  </Text>

                  <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
                    {sortedEmailTransactions.length > 0 ? (
                      sortedEmailTransactions.map((tx) => {
                        const txDate = new Date(tx.date).toLocaleDateString('ja-JP', { month: 'short', day: 'numeric', weekday: 'short' });
                        return (
                          <TouchableOpacity
                            key={tx.id}
                            onPress={() => {
                              setDuplicateCandidates(prev => prev.map(c => 
                                c.id === activeCandidateId 
                                  ? { ...c, existingTx: tx, resolution: 'replace' } 
                                  : c
                              ));
                              setIsManualSelectModalVisible(false);
                            }}
                            style={{
                              backgroundColor: colors.card,
                              padding: 16,
                              borderRadius: 16,
                              marginBottom: 10,
                              borderWidth: 1,
                              borderColor: colors.border,
                              flexDirection: 'row',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}
                          >
                            <View style={{ flex: 1, marginRight: 12 }}>
                              <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.primary }}>{txDate}</Text>
                              <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.text, marginTop: 2 }} numberOfLines={1}>{tx.payee || '利用先不明'}</Text>
                              <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
                                {tx.memo || ''}
                              </Text>
                              <TransactionBadges tx={tx} />
                            </View>
                            <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text }}>
                              ¥{Math.abs(tx.amount).toLocaleString()}
                            </Text>
                          </TouchableOpacity>
                        );
                      })
                    ) : (
                      <View style={{ padding: 40, alignItems: 'center' }}>
                        <Text style={{ color: colors.textMuted }}>選択可能な既存メール取引がありません</Text>
                      </View>
                    )}
                  </ScrollView>

                  <View style={{ paddingTop: 16 }}>
                    <TouchableOpacity
                      onPress={() => setIsManualSelectModalVisible(false)}
                      style={{ padding: 16, borderRadius: 16, backgroundColor: colors.inputBg, alignItems: 'center' }}
                    >
                      <Text style={{ fontWeight: 'bold', color: colors.textMuted }}>閉じる</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
