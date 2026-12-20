import { databaseService } from '../services/database';
import { useTransactionStore } from '../store/useTransactionStore';
import { emailParserService } from './emailParserService';
import { gmailService } from './gmailService';
import { useDeveloperStore } from '../store/useDeveloperStore';
import type { CreateTransactionInput, Transaction } from '../types/transaction';

export interface RakutenReplacementCandidate {
  id: string;
  accountId: string;
  transaction: CreateTransactionInput;
  importHash: string;
  noticeType?: 'quick' | 'final';
  options: Transaction[];
  selectedTransactionId: number;
  resolution: 'replace' | 'new';
}

export const emailImportService = {
  async importFromGmail(token: string) {
    // カテゴリマッピングの取得
    const categoryMappings = await databaseService.getAllPayeeCategoryMappings();

    const results = {
      total: 0,
      imported: 0,
      replaced: 0,
      skipped: 0,
      failed: 0,
      replacementCandidates: [] as RakutenReplacementCandidate[],
    };

    if (token === 'mock_token') {
      const logger = useDeveloperStore.getState();
      logger.addLog('info', 'Mock mode started');
      // 開発者用シミュレーションモード
      await new Promise(resolve => setTimeout(resolve, 1500));

      const mockEmailBody = `氏名 様
カード名称　：　【ＯＳ】ＪＣＢカードＷ　ＮＬ


　◆ご利用１
　　【ご利用日】　2026/04/29
　　【ご利用金額】　 280円
　　【ご利用先】　豊島屋　瀬戸小路／ＧＭＯＦＧ
　◆ご利用２
　　【ご利用日】　2026/04/29
　　【ご利用金額】　 500円
　　【ご利用先】　豊島屋　本店／ＧＭＯＦＧ

　※本通知は、カードご利用時に通知していないものが対象です。`;

      const from = 'mail@qa.jcb.co.jp';
      const msgId = 'mock_msg_jcb_multi_' + Date.now();

      logger.addLog('debug', `Parsing mock multi-transaction email from ${from}`);
      const parsedTransactions = emailParserService.parseEmail(from, mockEmailBody, msgId);
      logger.addLog('debug', `Parsed ${parsedTransactions.length} transactions`);
      const store = useTransactionStore.getState();

      for (let i = 0; i < parsedTransactions.length; i++) {
        const parsed = parsedTransactions[i];
        logger.addLog('info', `Adding transaction ${i + 1}/${parsedTransactions.length}: ${parsed.payee}`);

        let accountId = 'card';
        const accounts = store.accounts;
        const mappedId = await databaseService.getSetting('gmail_account_id_jcb');

        if (mappedId && accounts.some(a => a.id === mappedId)) {
          accountId = mappedId;
        } else {
          accountId = accounts.find(a => a.name.includes('JCB'))?.id || 'card';
        }

        const category_id = categoryMappings[parsed.payee] || 'others';

        await store.addTransaction({
          amount: parsed.amount,
          date: parsed.date,
          payee: parsed.payee,
          category_id,
          account_id: accountId,
          memo: null,
          import_hash: `${msgId}_${i}`,
        });
        results.imported++;
      }

      const accountId = await databaseService.getSetting('gmail_account_id_jcb') || 'card';
      await databaseService.updateLastEmailImportedAt(accountId, new Date().toISOString());
      logger.addLog('info', 'Mock transactions added successfully');

      return results;
    }

    const logger = useDeveloperStore.getState();
    logger.addLog('info', 'Starting Gmail import...');

    // 各口座の最終メール読み込み日時を取得して after: フィルタ用日付を生成
    const store = useTransactionStore.getState();
    const accounts = store.accounts;
    const existingTransactions = await databaseService.getAllTransactions();
    const pendingReplacementAccountIds = new Set<string>();

    const getLocalDateString = (dateString: string) => {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return '';
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };

    const dateMode = (await databaseService.getSetting('gmail_import_date_mode')) || 'auto';
    const manualDateRaw = await databaseService.getSetting('gmail_import_manual_date');
    const normalizedManualDate = manualDateRaw
      ? manualDateRaw.trim().replace(/-/g, '/')
      : null;
    const isValidManualDate = Boolean(
      normalizedManualDate && /^\d{4}\/\d{2}\/\d{2}$/.test(normalizedManualDate)
    );

    // lastEmailImportedAt が設定されていれば「1日前」の日付を返し、未設定なら null（全期間検索）
    const getAfterDate = (accountId: string | null): string | null => {
      if (dateMode === 'manual') {
        return isValidManualDate ? normalizedManualDate : null;
      }
      if (accountId) {
        const account = accounts.find(a => a.id === accountId);
        if (account?.lastEmailImportedAt) {
          // Gmail の after: フィルタは YYYY/MM/DD 形式
          // 取りこぼし防止のため1日余裕を持たせる
          const d = new Date(account.lastEmailImportedAt);
          d.setDate(d.getDate() - 1);
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, '0');
          const day = String(d.getDate()).padStart(2, '0');
          return `${y}/${m}/${day}`;
        }
      }
      // 未設定の場合は全期間検索（after: フィルタなし）
      return null;
    };

    const rakutenAccountId = await databaseService.getSetting('gmail_account_id_rakuten');
    const vpassAccountId = await databaseService.getSetting('gmail_account_id_vpass');
    const jcbAccountId = await databaseService.getSetting('gmail_account_id_jcb');
    const jpbankAccountId = await databaseService.getSetting('gmail_account_id_jpbank');

    const rakutenAfter = getAfterDate(rakutenAccountId);
    const vpassAfter = getAfterDate(vpassAccountId);
    const jcbAfter = getAfterDate(jcbAccountId);
    const jpbankAfter = getAfterDate(jpbankAccountId);

    logger.addLog('info', `Gmail検索範囲 (${dateMode === 'manual' ? '手動' : '自動'}): 楽天=${rakutenAfter ?? '全期間'}, 三井住友=${vpassAfter ?? '全期間'}, JCB=${jcbAfter ?? '全期間'}, ゆうちょ=${jpbankAfter ?? '全期間'}`);

    // クレジットカードごとに検索クエリを実行（after: フィルタは設定済みの場合のみ付与）
    const buildQuery = (base: string, after: string | null) => after ? `${base} after:${after}` : base;
    const queries = [
      buildQuery('from:info@mail.rakuten-card.co.jp subject:"カード利用のお知らせ"', rakutenAfter),
      buildQuery('from:mail@vpass.ne.jp subject:"【三井住友カード】ご利用のお知らせ"', vpassAfter),
      buildQuery('from:mail@qa.jcb.co.jp subject:"JCBカード／ショッピングご利用のお知らせ"', jcbAfter),
      buildQuery('subject:"ご利用のお知らせ【ゆうちょ銀行】"', jpbankAfter),
    ];

    const affectedAccountIds = new Set<string>();

    for (const query of queries) {
      try {
        logger.addLog('debug', `Searching Gmail with query: ${query}`);
        const messages = await gmailService.listMessages(token, query);
        logger.addLog('info', `Found ${messages.length} messages for query: ${query}`);

        for (const msg of messages) {
          try {
            // メッセージ本文取得
            logger.addLog('debug', `Fetching message details for ${msg.id}...`);
            const fullMsg = await gmailService.getMessage(token, msg.id);
            logger.addLog('debug', `Message from: ${fullMsg.from}`);

            // パース実行
            const parsedTransactions = emailParserService.parseEmail(fullMsg.from, fullMsg.body, fullMsg.id);

            if (parsedTransactions.length > 0) {
              results.total += parsedTransactions.length;

              for (let i = 0; i < parsedTransactions.length; i++) {
                const parsed = parsedTransactions[i];
                // 1件のみの場合は従来のハッシュ、複数件の場合はインデックス付き
                const currentHash = parsedTransactions.length > 1 ? `${fullMsg.id}_${i}` : fullMsg.id;

                // 重複チェック
                const exists = await databaseService.isImportHashExists(currentHash);
                if (exists) {
                  logger.addLog('debug', `Skipping transaction ${currentHash} (already imported)`);
                  results.skipped++;
                  continue;
                }

                logger.addLog('info', `Parsed transaction: ${parsed.payee}, ${parsed.amount}円`);

                let accountId = 'card';

                let mappedId: string | null = null;
                if (fullMsg.from.includes('rakuten-card')) {
                  mappedId = rakutenAccountId;
                } else if (fullMsg.from.includes('vpass')) {
                  mappedId = vpassAccountId;
                } else if (fullMsg.from.includes('jcb.co.jp')) {
                  mappedId = jcbAccountId;
                } else if (fullMsg.from.includes('jpbank') || fullMsg.body.includes('ゆうちょ銀行') || fullMsg.body.includes('ＪＰ  ＢＡＮＫ')) {
                  mappedId = jpbankAccountId;
                }

                if (mappedId && accounts.some(a => a.id === mappedId)) {
                  accountId = mappedId;
                } else {
                  if (fullMsg.from.includes('rakuten-card')) {
                    accountId = accounts.find(a => a.name.includes('楽天'))?.id || 'card';
                  } else if (fullMsg.from.includes('vpass')) {
                    accountId = accounts.find(a => a.name.includes('三井住友'))?.id || 'card';
                  } else if (fullMsg.from.includes('jcb.co.jp')) {
                    accountId = accounts.find(a => a.name.includes('JCB'))?.id || 'card';
                  } else if (fullMsg.from.includes('jpbank') || fullMsg.body.includes('ゆうちょ銀行') || fullMsg.body.includes('ＪＰ  ＢＡＮＫ')) {
                    accountId = accounts.find(a => a.name.includes('ゆうちょ') || a.name.includes('JP'))?.id || 'card';
                  }
                }

                const category_id = categoryMappings[parsed.payee] || 'others';

                const manualTransactions = fullMsg.from.includes('rakuten-card')
                  ? existingTransactions.filter(transaction =>
                    transaction.account_id === accountId &&
                    transaction.transfer_id === null &&
                    !transaction.is_planned &&
                    transaction.amount === parsed.amount &&
                    (transaction.import_hash === null || (
                      parsed.noticeType === 'final' &&
                      transaction.payee === '楽天カード利用' &&
                      transaction.import_hash !== null
                    )) &&
                    Math.abs(new Date(transaction.date).getTime() - new Date(parsed.date).getTime()) <= 1.5 * 24 * 60 * 60 * 1000
                  )
                  : [];

                if (manualTransactions.length > 0) {
                  const exactDateMatch = manualTransactions.find(transaction =>
                    getLocalDateString(transaction.date) === getLocalDateString(parsed.date)
                  );
                  const options = [...manualTransactions].sort((a, b) =>
                    Math.abs(new Date(a.date).getTime() - new Date(parsed.date).getTime()) -
                    Math.abs(new Date(b.date).getTime() - new Date(parsed.date).getTime())
                  );
                  results.replacementCandidates.push({
                    id: currentHash,
                    accountId,
                    transaction: {
                      amount: parsed.amount,
                      date: parsed.date,
                      payee: parsed.payee,
                      category_id,
                      account_id: accountId,
                      memo: null,
                      import_hash: currentHash,
                    },
                    importHash: currentHash,
                    noticeType: parsed.noticeType,
                    options,
                    selectedTransactionId: (exactDateMatch || options[0]).id,
                    resolution: 'replace',
                  });
                  pendingReplacementAccountIds.add(accountId);
                  continue;
                }

                await store.addTransaction({
                  amount: parsed.amount,
                  date: parsed.date,
                  payee: parsed.payee,
                  category_id,
                  account_id: accountId,
                  memo: null,
                  import_hash: currentHash,
                });

                affectedAccountIds.add(accountId);
                results.imported++;
                logger.addLog('success', `Imported: ${parsed.payee}`);
              }
            } else {
              logger.addLog('warn', `Failed to parse message from ${fullMsg.from}`);
              results.failed++;
              results.total++;
            }
          } catch (e: any) {
            logger.addLog('error', `Failed to process message ${msg.id}: ${e.message}`);
            results.failed++;
            results.total++;
          }
        }

      } catch (e: any) {
        logger.addLog('error', `Failed to list messages for query "${query}": ${e.message}`);
      }
    }

    // 解析失敗がなかった場合のみ最終読み込み日時を更新（失敗したメールを次回再取得できるようにする）
    if (results.failed === 0) {
      const now = new Date().toISOString();
      const mappedAccounts = [
        await databaseService.getSetting('gmail_account_id_rakuten'),
        await databaseService.getSetting('gmail_account_id_vpass'),
        await databaseService.getSetting('gmail_account_id_jcb'),
        await databaseService.getSetting('gmail_account_id_jpbank'),
      ].filter(id => id !== null) as string[];

      // 実際に取引があったアカウントも追加（マッピングがない場合のフォールバック等）
      for (const id of affectedAccountIds) {
        if (!mappedAccounts.includes(id)) {
          mappedAccounts.push(id);
        }
      }

      for (const accountId of mappedAccounts) {
        if (!pendingReplacementAccountIds.has(accountId)) {
          await databaseService.updateLastEmailImportedAt(accountId, now);
        }
      }
    } else {
      logger.addLog('warn', `Skipped updating lastEmailImportedAt because ${results.failed} message(s) failed to parse.`);
    }

    logger.addLog('info', `Import process finished. Results: ${JSON.stringify(results)}`);
    return results;
  }
};
