import { useDeveloperStore } from '../store/useDeveloperStore';

export interface ParsedEmailTransaction {
  amount: number;
  date: string;
  payee: string;
  gmail_message_id: string;
  noticeType?: 'quick' | 'final';
}

export interface EmailParser {
  name: string;
  fromAddress: string;
  parse(body: string, messageId: string): ParsedEmailTransaction[];
}

class RakutenCardParser implements EmailParser {
  name = '楽天カード';
  fromAddress = 'info@mail.rakuten-card.co.jp';

  parse(body: string, messageId: string): ParsedEmailTransaction[] {
    const normalizedBody = body
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&yen;|&#165;/gi, '円');

    if (/ご利用日\s*ご利用先\s*ご利用金額/.test(normalizedBody)) {
      const finalNoticePattern = /(\d{4}\/\d{2}\/\d{2})\s+([^\r\n\t]+?)\s+([\d,]+)\s*円/g;
      const finalNoticeTransactions: ParsedEmailTransaction[] = [];
      for (const match of normalizedBody.matchAll(finalNoticePattern)) {
        finalNoticeTransactions.push({
          amount: -parseInt(match[3].replace(/,/g, ''), 10),
          date: new Date(match[1]).toISOString(),
          payee: match[2].trim(),
          gmail_message_id: messageId,
          noticeType: 'final',
        });
      }
      return finalNoticeTransactions;
    }

    const quickNoticePattern = /(\d{4}\/\d{2}\/\d{2})\s*本人\s*([\d,]+)\s*円/g;
    const quickNoticeTransactions: ParsedEmailTransaction[] = [];
    for (const match of normalizedBody.matchAll(quickNoticePattern)) {
      quickNoticeTransactions.push({
        amount: -parseInt(match[2].replace(/,/g, ''), 10),
        date: new Date(match[1]).toISOString(),
        payee: '楽天カード利用',
        gmail_message_id: messageId,
        noticeType: 'quick',
      });
    }

    if (quickNoticeTransactions.length > 0) {
      return quickNoticeTransactions;
    }

    const amountMatch = normalizedBody.match(/利用金額：\s*([\d,]+)\s*円/);
    const dateMatch = normalizedBody.match(/利用日：\s*(\d{4}\/\d{2}\/\d{2})/);
    const merchantMatch = normalizedBody.match(/利用先：\s*(.*)/);

    if (amountMatch && dateMatch && merchantMatch) {
      try {
        return [{
          amount: -parseInt(amountMatch[1].replace(/,/g, '')),
          date: new Date(dateMatch[1]).toISOString(),
          payee: merchantMatch[1].trim(),
          gmail_message_id: messageId,
        }];
      } catch (e) {
        logger.addLog('error', `Rakuten parse error (${messageId}): ${e}`);
        return [];
      }
    }

    logger.addLog(
      'warn',
      `Rakuten parse failed (${messageId}): amount=${Boolean(amountMatch)}, date=${Boolean(dateMatch)}, merchant=${Boolean(merchantMatch)}`
    );
    const preview = body.replace(/\r\n/g, '\n').slice(0, 500);
    logger.addLog('debug', `Rakuten body preview (${messageId}):\n${preview}`);
    return [];
  }
}

class VpassParser implements EmailParser {
  name = '三井住友カード (Vpass)';
  fromAddress = 'mail@vpass.ne.jp';

  parse(body: string, messageId: string): ParsedEmailTransaction[] {
    const amountMatch = body.match(/利用金額\s*([\d,]+)円/);
    const dateMatch = body.match(/利用日\s*(\d{4}\/\d{2}\/\d{2})/);
    const merchantMatch = body.match(/利用先\s*(.*)/);

    if (amountMatch && dateMatch && merchantMatch) {
      return [{
        amount: -parseInt(amountMatch[1].replace(/,/g, '')),
        date: new Date(dateMatch[1]).toISOString(),
        payee: merchantMatch[1].trim(),
        gmail_message_id: messageId,
      }];
    }
    return [];
  }
}

class JCBCardWParser implements EmailParser {
  name = 'JCBカードW';
  fromAddress = 'mail@qa.jcb.co.jp';

  parse(body: string, messageId: string): ParsedEmailTransaction[] {
    const transactions: ParsedEmailTransaction[] = [];
    const logger = useDeveloperStore.getState();

    // 複数件ある場合のパターンのチェック (◆ご利用１, ◆ご利用２...)
    const multiPattern = /◆ご利用[0-9１-９]+[\s\S]*?【ご利用先】\s*(.*)/g;
    const multiMatches = body.matchAll(multiPattern);

    let matchFound = false;
    for (const match of multiMatches) {
      matchFound = true;
      const block = match[0];
      const amountMatch = block.match(/【ご利用金額】\s*([\d,]+)円/);
      // 日付は「ご利用日」または「ご利用日時(日本時間)」の両方に対応
      const dateMatch = block.match(/【ご利用(?:日|日時\(日本時間\))】\s*(\d{4}\/\d{2}\/\d{2})/);
      const merchantMatch = block.match(/【ご利用先】\s*(.*)/);

      if (amountMatch && dateMatch && merchantMatch) {
        try {
          const amount = -parseInt(amountMatch[1].replace(/,/g, '').trim());
          const dateStr = dateMatch[1].replace(/\//g, '-');
          const date = new Date(dateStr).toISOString();

          transactions.push({
            amount,
            date,
            payee: merchantMatch[1].trim(),
            gmail_message_id: messageId,
          });
        } catch (e) {
          logger.addLog('error', `JCB multi-parse error: ${e}`);
        }
      }
    }

    // 複数件パターンが見つからない場合は単一形式を試す
    if (!matchFound) {
      const amountMatch = body.match(/【ご利用金額】\s*([\d,]+)円/);
      const dateMatch = body.match(/【ご利用(?:日|日時\(日本時間\))】\s*(\d{4}\/\d{2}\/\d{2})/);
      const merchantMatch = body.match(/【ご利用先】\s*(.*)/);

      if (amountMatch && dateMatch && merchantMatch) {
        try {
          const amount = -parseInt(amountMatch[1].replace(/,/g, '').trim());
          const dateStr = dateMatch[1].replace(/\//g, '-');
          const date = new Date(dateStr).toISOString();

          transactions.push({
            amount,
            date,
            payee: merchantMatch[1].trim(),
            gmail_message_id: messageId,
          });
        } catch (e) {
          logger.addLog('error', `JCB single-parse error: ${e}`);
        }
      }
    }

    logger.addLog('debug', `JCB Parser: Found ${transactions.length} transactions`);
    return transactions;
  }
}

class JPBankCardParser implements EmailParser {
  name = 'JP BANK カード';
  fromAddress = 'jpbank-card.jp';

  parse(body: string, messageId: string): ParsedEmailTransaction[] {
    const amountMatch = body.match(/◇利用金額：\s*([\d,]+)\s*円/);
    const dateMatch = body.match(/◇利用日：\s*(\d{4}\/\d{2}\/\d{2})/);
    const merchantMatch = body.match(/◇利用先：\s*(.*)/);

    if (amountMatch && dateMatch && merchantMatch) {
      const dateStr = dateMatch[1].replace(/\//g, '-');
      return [{
        amount: -parseInt(amountMatch[1].replace(/,/g, ''), 10),
        date: new Date(dateStr).toISOString(),
        payee: merchantMatch[1].trim(),
        gmail_message_id: messageId,
      }];
    }
    return [];
  }
}

export const emailParserService = {
  parsers: [
    new RakutenCardParser(),
    new VpassParser(),
    new JCBCardWParser(),
    new JPBankCardParser(),
  ] as EmailParser[],

  parseEmail(from: string, body: string, messageId: string): ParsedEmailTransaction[] {
    const logger = useDeveloperStore.getState();
    logger.addLog('debug', `Searching parser for: ${from}`);
    let parser = this.parsers.find(p => from.includes(p.fromAddress));
    if (!parser && (body.includes('ゆうちょ銀行') || body.includes('ＪＰ  ＢＡＮＫ') || body.includes('JP BANK'))) {
      parser = this.parsers.find(p => p instanceof JPBankCardParser);
    }
    if (parser) {
      logger.addLog('debug', `Using parser: ${parser.name}`);
      try {
        const results = parser.parse(body, messageId);
        logger.addLog('debug', `Parser result for ${parser.name}: ${results.length} found`);
        return results;
      } catch (e: any) {
        logger.addLog('error', `Parser error in ${parser.name}: ${e.message}`);
        return [];
      }
    }
    logger.addLog('warn', `No matching parser found for sender: ${from}`);
    return [];
  },
};

