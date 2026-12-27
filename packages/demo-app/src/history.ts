export interface ConfirmedQuote {
  id: string;
  amount: number;
  fee: number;
  status: 'confirmed';
}

const history: ConfirmedQuote[] = [];
let nextQuoteNumber = 1001;

export function confirmQuote(amount: number, fee: number): ConfirmedQuote {
  const quote: ConfirmedQuote = {
    id: `Q-${nextQuoteNumber}`,
    amount,
    fee,
    status: 'confirmed',
  };
  nextQuoteNumber += 1;
  history.push(quote);
  return quote;
}

export function listHistory(): readonly ConfirmedQuote[] {
  return [...history];
}
