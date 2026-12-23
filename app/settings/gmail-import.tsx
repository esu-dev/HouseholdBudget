import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Stack, useRouter } from 'expo-router';

// Expo Goで実行されているかどうかを判別
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

// @react-native-google-signin/google-signin はネイティブモジュールのため、Expo Goでは利用不可
// ビルド後（Development Buildを含む）のみインポートするようにする
let GoogleSignin: any = null;
let statusCodes: any = null;

if (!isExpoGo) {
    try {
        const GoogleSigninModule = require('@react-native-google-signin/google-signin');
        GoogleSignin = GoogleSigninModule.GoogleSignin;
        statusCodes = GoogleSigninModule.statusCodes;
    } catch (e) {
        console.warn('GoogleSignin module could not be loaded', e);
    }
}
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { AlertCircle, Calendar, CheckCircle2, ChevronLeft, Info, LogOut, Mail, RefreshCw, Terminal } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, ScrollView, Share, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppColorScheme } from '../../hooks/useAppColorScheme';
import { databaseService } from '../../services/database';
import { creditCardPaymentService } from '../../services/creditCardPaymentService';
import { emailImportService, RakutenReplacementCandidate } from '../../services/emailImportService';
import { gmailService } from '../../services/gmailService';
import { useTransactionStore } from '../../store/useTransactionStore';
import { useDeveloperStore } from '../../store/useDeveloperStore';


// TODO: 本番環境では正しいクライアントIDを設定してください
const IOS_CLIENT_ID = '707898512731-491f9ltfgsoq46j1sff1pb8gqs4bnrqs.apps.googleusercontent.com';
const ANDROID_CLIENT_ID = 'YOUR_ANDROID_CLIENT_ID.apps.googleusercontent.com';
const WEB_CLIENT_ID = '707898512731-p86et55uhib8kvbcuj27vl5tide4mrf5.apps.googleusercontent.com';

export default function GmailImportScreen() {
    const router = useRouter();
    const colorScheme = useAppColorScheme();
    const isDark = colorScheme === 'dark';
    const [isLoading, setIsLoading] = useState(false);
    const [token, setToken] = useState<string | null>(null);
    const [importResult, setImportResult] = useState<any>(null);
    const [replacementCandidates, setReplacementCandidates] = useState<RakutenReplacementCandidate[]>([]);
    const [isReplacementModalVisible, setIsReplacementModalVisible] = useState(false);
    const { isDeveloperMode, logs, clearLogs } = useDeveloperStore();
    const [showLogs, setShowLogs] = useState(false);

    useEffect(() => {
        if (!isExpoGo && GoogleSignin) {
            GoogleSignin.configure({
                scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
                iosClientId: IOS_CLIENT_ID,
                // androidClientId: ANDROID_CLIENT_ID,
            });
        }
        checkToken();
        loadMappings();
    }, []);

    const colors = {
        background: isDark ? '#0f172a' : '#f8fafc',
        card: isDark ? '#1e293b' : 'white',
        text: isDark ? '#f1f5f9' : '#0f172a',
        textMuted: isDark ? '#94a3b8' : '#64748b',
        border: isDark ? '#334155' : '#e2e8f0',
        indigo: '#6366f1',
    };

    const { accounts } = useTransactionStore();
    const [mappings, setMappings] = useState<Record<string, string>>({
        rakuten: '',
        jcb: '',
        jpbank: '',
    });
    const [startDateMode, setStartDateMode] = useState<'auto' | 'manual'>('auto');
    const [manualStartDate, setManualStartDate] = useState<Date>(() => {
        const d = new Date();
        d.setMonth(d.getMonth() - 1);
        return d;
    });
    const [showStartDatePicker, setShowStartDatePicker] = useState(false);

    const loadMappings = async () => {
        const rakuten = await databaseService.getSetting('gmail_account_id_rakuten');
        const jcb = await databaseService.getSetting('gmail_account_id_jcb');
        const jpbank = await databaseService.getSetting('gmail_account_id_jpbank');
        setMappings({
            rakuten: rakuten || '',
            jcb: jcb || '',
            jpbank: jpbank || '',
        });

        const savedMode = await databaseService.getSetting('gmail_import_start_mode');
        setStartDateMode(savedMode === 'manual' ? 'manual' : 'auto');

        const savedDate = await databaseService.getSetting('gmail_import_start_date');
        if (savedDate) {
            const parsed = new Date(savedDate);
            if (!isNaN(parsed.getTime())) {
                setManualStartDate(parsed);
            }
        }
    };

    const handleChangeStartDateMode = async (mode: 'auto' | 'manual') => {
        setStartDateMode(mode);
        await databaseService.updateSetting('gmail_import_start_mode', mode);
        if (mode === 'manual') {
            await databaseService.updateSetting('gmail_import_start_date', manualStartDate.toISOString());
        }
    };

    const handleManualStartDateChange = async (event: DateTimePickerEvent, selectedDate?: Date) => {
        if (Platform.OS !== 'ios') {
            setShowStartDatePicker(false);
        }
        if (event.type === 'dismissed' || !selectedDate) {
            return;
        }
        setManualStartDate(selectedDate);
        await databaseService.updateSetting('gmail_import_start_date', selectedDate.toISOString());
    };

    const formatDisplayDate = (date: Date) => {
        return `${date.getFullYear()}年${String(date.getMonth() + 1).padStart(2, '0')}月${String(date.getDate()).padStart(2, '0')}日`;
    };

    const updateMapping = async (key: string, accountId: string) => {
        await databaseService.updateSetting(`gmail_account_id_${key}`, accountId);
        setMappings(prev => ({ ...prev, [key]: accountId }));
    };

    const showAccountPicker = (key: string, title: string) => {
        const cardAccounts = accounts.filter(a => a.type === 'card');
        Alert.alert(
            title,
            '紐付ける口座を選択してください',
            [
                { text: 'キャンセル', style: 'cancel' },
                ...cardAccounts.map(account => ({
                    text: account.name,
                    onPress: () => updateMapping(key, account.id)
                }))
            ]
        );
    };

    const MappingItem = ({ label, mappingKey, title }: { label: string, mappingKey: string, title: string }) => {
        const accountId = mappings[mappingKey];
        const accountName = accounts.find(a => a.id === accountId)?.name || '未設定（自動判別）';

        const handleCopyLogs = async () => {
        if (logs.length === 0) {
            Alert.alert('情報', 'コピーするログがありません。');
            return;
        }
        const text = logs
            .map(log => `${new Date(log.timestamp).toLocaleTimeString()} [${log.level.toUpperCase()}] ${log.message}`)
            .join('\n');

        try {
            if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
                await navigator.clipboard.writeText(text);
                Alert.alert('完了', 'デバッグログをクリップボードにコピーしました。');
            } else {
                await Share.share({ message: text });
            }
        } catch (e: any) {
            Alert.alert('エラー', `ログのコピーに失敗しました: ${e.message}`);
        }
    };

    return (
            <TouchableOpacity
                onPress={() => showAccountPicker(mappingKey, title)}
                style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border
                }}
            >
                <Text style={{ color: colors.text, fontSize: 14 }}>{label}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ color: accountId ? colors.indigo : colors.textMuted, fontSize: 14, marginRight: 4 }}>
                        {accountName}
                    </Text>
                    <Info size={14} color={colors.textMuted} />
                </View>
            </TouchableOpacity>
        );
    };

    const handleLogin = async () => {
        if (isExpoGo || !GoogleSignin) {
            Alert.alert('機能制限', 'Googleログインはビルドされたアプリでのみ利用可能です。');
            return;
        }
        try {
            await GoogleSignin.hasPlayServices();
            const userInfo = await GoogleSignin.signIn();
            const tokens = await GoogleSignin.getTokens();
            
            if (tokens.accessToken) {
                setToken(tokens.accessToken);
                gmailService.saveToken(tokens.accessToken);
            }
        } catch (error: any) {
            if (statusCodes && error.code === statusCodes.SIGN_IN_CANCELLED) {
                // キャンセルされた
            } else if (statusCodes && error.code === statusCodes.IN_PROGRESS) {
                // すでに進行中
            } else if (statusCodes && error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
                Alert.alert('エラー', 'Google Play Servicesが利用できません。');
            } else {
                Alert.alert('ログインエラー', error.message);
            }
        }
    };

    const checkToken = async () => {
        const validToken = await gmailService.getValidToken(GoogleSignin);
        if (validToken) {
            setToken(validToken);
        }
    };

    const handleImport = async () => {
        if (!token) return;
        setIsLoading(true);
        setImportResult(null);
        try {
            const result = await emailImportService.importFromGmail(token);
            setImportResult(result);
            setReplacementCandidates(result.replacementCandidates);
            setIsReplacementModalVisible(result.replacementCandidates.length > 0);
            const { fetchData } = useTransactionStore.getState();
            await fetchData();
        } catch (e: any) {
            if (e.message === 'Unauthorized') {
                setToken(null);
                Alert.alert('認証エラー', 'セッションが切れました。再度ログインしてください。');
            } else {
                Alert.alert('エラー', 'インポート中に問題が発生しました。');
            }
        } finally {
            setIsLoading(false);
        }
    };

    const handleSaveReplacementChoices = async () => {
        const selectedIds = replacementCandidates
            .filter(candidate => candidate.resolution === 'replace')
            .map(candidate => candidate.selectedTransactionId);
        if (new Set(selectedIds).size !== selectedIds.length) {
            Alert.alert('選択エラー', '同じ取引を複数回置換することはできません。置換先を選び直してください。');
            return;
        }

        setIsLoading(true);
        try {
            let imported = 0;
            let replaced = 0;
            const affectedAccountIds = new Set<string>();

            for (const candidate of replacementCandidates) {
                if (candidate.resolution === 'new') {
                    await databaseService.addTransaction(candidate.transaction);
                    imported++;
                } else {
                    const existingTransaction = candidate.options.find(
                        transaction => transaction.id === candidate.selectedTransactionId
                    );
                    if (!existingTransaction) {
                        throw new Error(`Selected replacement transaction not found: ${candidate.selectedTransactionId}`);
                    }
                    await databaseService.updateTransaction({
                        ...existingTransaction,
                        amount: candidate.transaction.amount,
                        category_id: candidate.noticeType === 'final' && existingTransaction.payee === '楽天カード利用'
                            ? candidate.transaction.category_id
                            : existingTransaction.category_id,
                        date: candidate.transaction.date,
                        payee: candidate.transaction.payee,
                        import_hash: candidate.importHash,
                    });
                    replaced++;
                }
                affectedAccountIds.add(candidate.accountId);
            }

            for (const accountId of affectedAccountIds) {
                await databaseService.updateLastEmailImportedAt(accountId, new Date().toISOString());
                await creditCardPaymentService.updateTransferForDate(accountId);
            }

            await useTransactionStore.getState().fetchData();
            setImportResult((current: any) => ({
                ...current,
                imported: current.imported + imported,
                replaced: current.replaced + replaced,
                replacementCandidates: [],
            }));
            setReplacementCandidates([]);
            setIsReplacementModalVisible(false);
            Alert.alert('完了', `メールの取込が完了しました。\n(新規追加: ${imported}件、置換更新: ${replaced}件)`);
        } catch (error) {
            console.error('Failed to apply Rakuten email replacement choices:', error);
            Alert.alert('エラー', '選択した取引の反映に失敗しました。内容を確認して再度お試しください。');
        } finally {
            setIsLoading(false);
        }
    };

    const handleLogout = async () => {
        try {
            if (!isExpoGo && GoogleSignin) {
                await GoogleSignin.signOut();
            }
        } catch (e) {}
        await gmailService.removeToken();
        setToken(null);
        setImportResult(null);
    };

    const handleCopyLogs = async () => {
        if (logs.length === 0) {
            Alert.alert('情報', 'コピーするログがありません。');
            return;
        }
        const text = logs
            .map(log => `${new Date(log.timestamp).toLocaleTimeString()} [${log.level.toUpperCase()}] ${log.message}`)
            .join('\n');

        try {
            if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
                await navigator.clipboard.writeText(text);
                Alert.alert('完了', 'デバッグログをクリップボードにコピーしました。');
            } else {
                await Share.share({ message: text });
            }
        } catch (e: any) {
            Alert.alert('エラー', `ログのコピーに失敗しました: ${e.message}`);
        }
    };

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top', 'left', 'right']}>
            <Stack.Screen options={{ headerShown: false }} />

            <Modal
                visible={isReplacementModalVisible}
                animationType="slide"
                onRequestClose={() => {}}
            >
                <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
                    <View style={{ paddingHorizontal: 20, paddingVertical: 16, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                        <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text }}>置換する取引を選択</Text>
                        <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 6 }}>
                            メールの取引ごとに、手入力取引や速報版の置換先、または新規追加を選んでください。
                        </Text>
                    </View>
                    <ScrollView style={{ flex: 1, padding: 16 }}>
                        {replacementCandidates.map((candidate, index) => (
                            <View key={candidate.id} style={{ backgroundColor: colors.card, borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: colors.border }}>
                                <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.textMuted, marginBottom: 8 }}>
                                    メールの取引 {index + 1}
                                </Text>
                                <Text style={{ fontSize: 15, fontWeight: 'bold', color: colors.text }}>
                                    {new Date(candidate.transaction.date).toLocaleDateString('ja-JP')}　{candidate.transaction.payee}
                                </Text>
                                <Text style={{ fontSize: 15, fontWeight: 'bold', color: colors.text, marginTop: 3, marginBottom: 14 }}>
                                    ¥{Math.abs(candidate.transaction.amount).toLocaleString()}
                                </Text>

                                <TouchableOpacity
                                    onPress={() => setReplacementCandidates(previous => previous.map(item =>
                                        item.id === candidate.id ? { ...item, resolution: 'new' } : item
                                    ))}
                                    style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: candidate.resolution === 'new' ? colors.indigo : colors.border, backgroundColor: candidate.resolution === 'new' ? colors.indigo + '20' : colors.background, marginBottom: 10 }}
                                >
                                    <Text style={{ color: candidate.resolution === 'new' ? colors.indigo : colors.textMuted, fontWeight: 'bold', textAlign: 'center' }}>
                                        新規追加する
                                    </Text>
                                </TouchableOpacity>

                                <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.textMuted, marginBottom: 8 }}>
                                    置換する既存取引
                                </Text>
                                {candidate.options.map(transaction => {
                                    const isSelected = candidate.resolution === 'replace' && candidate.selectedTransactionId === transaction.id;
                                    const handleCopyLogs = async () => {
        if (logs.length === 0) {
            Alert.alert('情報', 'コピーするログがありません。');
            return;
        }
        const text = logs
            .map(log => `${new Date(log.timestamp).toLocaleTimeString()} [${log.level.toUpperCase()}] ${log.message}`)
            .join('\n');

        try {
            if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
                await navigator.clipboard.writeText(text);
                Alert.alert('完了', 'デバッグログをクリップボードにコピーしました。');
            } else {
                await Share.share({ message: text });
            }
        } catch (e: any) {
            Alert.alert('エラー', `ログのコピーに失敗しました: ${e.message}`);
        }
    };

    return (
                                        <TouchableOpacity
                                            key={transaction.id}
                                            onPress={() => setReplacementCandidates(previous => previous.map(item =>
                                                item.id === candidate.id
                                                    ? { ...item, selectedTransactionId: transaction.id, resolution: 'replace' }
                                                    : item
                                            ))}
                                            style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: isSelected ? colors.indigo : colors.border, backgroundColor: isSelected ? colors.indigo + '20' : colors.background, marginBottom: 8 }}
                                        >
                                            <Text style={{ color: isSelected ? colors.indigo : colors.text, fontWeight: 'bold' }}>
                                                {new Date(transaction.date).toLocaleDateString('ja-JP')}　{transaction.payee === '楽天カード利用' ? '速報版メール' : transaction.payee || '店名未設定'}
                                            </Text>
                                            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3 }}>
                                                ¥{Math.abs(transaction.amount).toLocaleString()}{isSelected ? '　選択中' : ''}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        ))}
                    </ScrollView>
                    <TouchableOpacity
                        disabled={isLoading}
                        onPress={handleSaveReplacementChoices}
                        style={{ backgroundColor: colors.indigo, padding: 16, borderRadius: 14, alignItems: 'center', margin: 16 }}
                    >
                        {isLoading ? <ActivityIndicator color="white" /> : <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 16 }}>選択した内容で取り込む</Text>}
                    </TouchableOpacity>
                </SafeAreaView>
            </Modal>

            {/* Header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.card }}>
                <TouchableOpacity
                    onPress={() => router.back()}
                    hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
                    style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                >
                    <ChevronLeft size={28} color={colors.text} />
                </TouchableOpacity>
                <Text style={{ flex: 1, textAlign: 'center', fontSize: 18, fontWeight: 'bold', color: colors.text, marginRight: 44 }}>
                    Gmail自動インポート
                </Text>
            </View>

            <ScrollView style={{ flex: 1, padding: 20 }}>
                {/* Account Mappings */}
                <View style={{ backgroundColor: colors.card, padding: 20, borderRadius: 24, marginBottom: 20 }}>
                    <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text, marginBottom: 16 }}>口座の紐付け設定</Text>
                    <MappingItem label="楽天カード" mappingKey="rakuten" title="楽天カードの設定" />
                    <MappingItem label="JCBカードW" mappingKey="jcb" title="JCBカードの設定" />
                    <MappingItem label="JP BANK カード" mappingKey="jpbank" title="JP BANK カードの設定" />
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 12 }}>
                        ※設定しない場合は、口座名から自動的に判別を試みます。
                    </Text>
                </View>

                {/* Import Start Date */}
                <View style={{ backgroundColor: colors.card, padding: 20, borderRadius: 24, marginBottom: 20 }}>
                    <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text, marginBottom: 12 }}>読み込み開始日</Text>

                    <View style={{ flexDirection: 'row', backgroundColor: colors.background, borderRadius: 12, padding: 4, marginBottom: 12 }}>
                        <TouchableOpacity
                            onPress={() => handleChangeStartDateMode('auto')}
                            style={{
                                flex: 1,
                                paddingVertical: 10,
                                borderRadius: 8,
                                alignItems: 'center',
                                backgroundColor: startDateMode === 'auto' ? colors.indigo : 'transparent',
                            }}
                        >
                            <Text style={{ fontSize: 14, fontWeight: 'bold', color: startDateMode === 'auto' ? 'white' : colors.textMuted }}>
                                自動（前回から）
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => handleChangeStartDateMode('manual')}
                            style={{
                                flex: 1,
                                paddingVertical: 10,
                                borderRadius: 8,
                                alignItems: 'center',
                                backgroundColor: startDateMode === 'manual' ? colors.indigo : 'transparent',
                            }}
                        >
                            <Text style={{ fontSize: 14, fontWeight: 'bold', color: startDateMode === 'manual' ? 'white' : colors.textMuted }}>
                                手動で指定
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {startDateMode === 'auto' ? (
                        <Text style={{ fontSize: 12, color: colors.textMuted, lineHeight: 18 }}>
                            口座ごとの最終読み込み日時の1日前から自動的に取得します（未読み込みの口座は全期間）。
                        </Text>
                    ) : (
                        <View>
                            <TouchableOpacity
                                onPress={() => setShowStartDatePicker(prev => !prev)}
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    paddingVertical: 12,
                                    paddingHorizontal: 14,
                                    borderRadius: 12,
                                    borderWidth: 1,
                                    borderColor: colors.border,
                                    backgroundColor: colors.background,
                                }}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <Calendar size={18} color={colors.indigo} style={{ marginRight: 8 }} />
                                    <Text style={{ color: colors.text, fontSize: 15, fontWeight: 'bold' }}>
                                        {formatDisplayDate(manualStartDate)}
                                    </Text>
                                </View>
                                <Text style={{ color: colors.indigo, fontSize: 13 }}>変更</Text>
                            </TouchableOpacity>
                            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 8, lineHeight: 18 }}>
                                指定した日付以降のメールを検索します（既に取り込み済みの取引は重複スキップされます）。
                            </Text>

                            {showStartDatePicker && (
                                <View style={{ marginTop: 8 }}>
                                    <DateTimePicker
                                        value={manualStartDate}
                                        mode="date"
                                        display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                                        maximumDate={new Date()}
                                        onChange={handleManualStartDateChange}
                                    />
                                    {Platform.OS === 'ios' && (
                                        <TouchableOpacity
                                            onPress={() => setShowStartDatePicker(false)}
                                            style={{ alignItems: 'center', paddingVertical: 8 }}
                                        >
                                            <Text style={{ color: colors.indigo, fontWeight: 'bold', fontSize: 14 }}>完了</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            )}
                        </View>
                    )}
                </View>

                <View style={{ backgroundColor: colors.card, padding: 24, borderRadius: 32, marginBottom: 24 }}>
                    <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: colors.indigo + '10', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
                        <Mail size={32} color={colors.indigo} />
                    </View>
                    <Text style={{ fontSize: 22, fontWeight: 'bold', color: colors.text, marginBottom: 12 }}>
                        利用通知メールから自動入力
                    </Text>
                    <Text style={{ fontSize: 14, color: colors.textMuted, lineHeight: 22, marginBottom: 24 }}>
                        Gmailに届くクレジットカードの利用通知メールを解析して、取引履歴を自動的に作成します。
                    </Text>

                    {!token ? (
                        <View style={{ gap: 12 }}>
                            <TouchableOpacity
                                onPress={handleLogin}
                                style={{
                                    backgroundColor: colors.indigo,
                                    padding: 18,
                                    borderRadius: 20,
                                    alignItems: 'center',
                                    flexDirection: 'row',
                                    justifyContent: 'center'
                                }}
                            >
                                <Text style={{ color: 'white', fontSize: 16, fontWeight: 'bold' }}>Googleでログインして開始</Text>
                            </TouchableOpacity>

                            {isExpoGo && (
                                <TouchableOpacity
                                    onPress={() => {
                                        setToken('mock_token');
                                        gmailService.saveToken('mock_token');
                                        Alert.alert('開発者モード', 'モックトークンを使用してログインしました。実際のメール取得は行わず、シミュレーション結果を返します。');
                                    }}
                                    style={{
                                        backgroundColor: isDark ? '#334155' : '#f1f5f9',
                                        padding: 16,
                                        borderRadius: 20,
                                        alignItems: 'center',
                                        flexDirection: 'row',
                                        justifyContent: 'center',
                                        borderWidth: 1,
                                        borderColor: colors.border,
                                        borderStyle: 'dashed'
                                    }}
                                >
                                    <Terminal size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
                                    <Text style={{ color: colors.textMuted, fontSize: 14, fontWeight: 'bold' }}>開発者用モックログイン</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    ) : (
                        <View style={{ gap: 12 }}>
                            <TouchableOpacity
                                disabled={isLoading}
                                onPress={handleImport}
                                style={{
                                    backgroundColor: colors.indigo,
                                    padding: 18,
                                    borderRadius: 20,
                                    alignItems: 'center',
                                    flexDirection: 'row',
                                    justifyContent: 'center'
                                }}
                            >
                                {isLoading ? (
                                    <ActivityIndicator color="white" style={{ marginRight: 10 }} />
                                ) : (
                                    <RefreshCw size={20} color="white" style={{ marginRight: 10 }} />
                                )}
                                <Text style={{ color: 'white', fontSize: 16, fontWeight: 'bold' }}>
                                    {isLoading ? 'インポート中...' : 'メールを取得して実行'}
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                onPress={handleLogout}
                                style={{
                                    padding: 16,
                                    alignItems: 'center',
                                    flexDirection: 'row',
                                    justifyContent: 'center'
                                }}
                            >
                                <LogOut size={16} color={colors.textMuted} style={{ marginRight: 8 }} />
                                <Text style={{ color: colors.textMuted, fontSize: 14 }}>ログアウト</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>

                {importResult && (
                    <View style={{ backgroundColor: colors.card, padding: 24, borderRadius: 32, marginBottom: 24 }}>
                        <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text, marginBottom: 20 }}>実行結果</Text>

                        <View style={{ gap: 16 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <CheckCircle2 size={20} color="#22c55e" style={{ marginRight: 10 }} />
                                    <Text style={{ color: colors.text }}>新しくインポート</Text>
                                </View>
                                <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text }}>{importResult.imported} 件</Text>
                            </View>

                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <Info size={20} color={colors.textMuted} style={{ marginRight: 10 }} />
                                    <Text style={{ color: colors.textMuted }}>重複スキップ</Text>
                                </View>
                                <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.textMuted }}>{importResult.skipped} 件</Text>
                            </View>

                            {importResult.replaced > 0 && (
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                        <CheckCircle2 size={20} color={colors.indigo} style={{ marginRight: 10 }} />
                                        <Text style={{ color: colors.text }}>手入力取引を置換</Text>
                                    </View>
                                    <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text }}>{importResult.replaced} 件</Text>
                                </View>
                            )}

                            {importResult.failed > 0 && (
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                        <AlertCircle size={20} color="#ef4444" style={{ marginRight: 10 }} />
                                        <Text style={{ color: '#ef4444' }}>解析失敗 / エラー</Text>
                                    </View>
                                    <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#ef4444' }}>{importResult.failed} 件</Text>
                                </View>
                            )}
                        </View>

                        <TouchableOpacity
                            onPress={() => router.push('/')}
                            style={{
                                marginTop: 24,
                                backgroundColor: isDark ? '#334155' : '#f1f5f9',
                                padding: 16,
                                borderRadius: 16,
                                alignItems: 'center'
                            }}
                        >
                            <Text style={{ fontWeight: 'bold', color: colors.text }}>ホームに戻って確認する</Text>
                        </TouchableOpacity>
                    </View>
                )}

                <View style={{ padding: 16, backgroundColor: isDark ? '#1e293b' : '#f1f5f9', borderRadius: 20, marginBottom: 40 }}>
                    <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.text, marginBottom: 8 }}>現在の対応カード</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, lineHeight: 18 }}>
                        • 楽天カード (利用通知メール){'\n'}
                        • JCBカードW (ショッピングご利用のお知らせ){'\n'}
                        • JP BANK カード (ご利用のお知らせ【ゆうちょ銀行】){'\n\n'}
                        ※メールの形式が変更された場合、正しく解析できないことがあります。
                    </Text>
                </View>

                {isDeveloperMode && (
                    <View style={{ marginBottom: 40 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                            <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text }}>デバッグログ</Text>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <TouchableOpacity
                                    onPress={() => setShowLogs(!showLogs)}
                                    style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.card }}
                                >
                                    <Text style={{ fontSize: 12, color: colors.indigo }}>{showLogs ? '閉じる' : '表示'}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={handleCopyLogs}
                                    style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.card }}
                                >
                                    <Text style={{ fontSize: 12, color: colors.indigo }}>コピー</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={clearLogs}
                                    style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.card }}
                                >
                                    <Text style={{ fontSize: 12, color: '#ef4444' }}>クリア</Text>
                                </TouchableOpacity>
                            </View>
                        </View>

                        {showLogs && (
                            <View style={{ backgroundColor: '#000', borderRadius: 16, padding: 12, minHeight: 200, maxHeight: 400 }}>
                                <ScrollView nestedScrollEnabled>
                                    {logs.length === 0 ? (
                                        <Text style={{ color: '#666', fontSize: 12, fontFamily: 'monospace' }}>ログはありません</Text>
                                    ) : (
                                        logs.map((log, i) => (
                                            <View key={i} style={{ marginBottom: 4 }}>
                                                <Text style={{ fontSize: 10, color: '#666' }}>
                                                    {new Date(log.timestamp).toLocaleTimeString()} [{log.level.toUpperCase()}]
                                                </Text>
                                                <Text selectable style={{
                                                    fontSize: 12,
                                                    color: log.level === 'error' ? '#ff4d4f' :
                                                        log.level === 'warn' ? '#faad14' :
                                                            log.level === 'success' ? '#52c41a' : '#ddd',
                                                    fontFamily: 'monospace'
                                                }}>
                                                    {log.message}
                                                </Text>
                                            </View>
                                        ))
                                    )}
                                </ScrollView>
                            </View>
                        )}
                    </View>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}
