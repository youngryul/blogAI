/** 무통장 입금 계좌 */
export const DEPOSIT_BANK_NAME = "카카오뱅크"
export const DEPOSIT_ACCOUNT_NUMBER = "3333089356108"
/** 예금주 (비워 두면 표시하지 않음) */
export const DEPOSIT_ACCOUNT_HOLDER = ""

export interface DepositAccount {
  bankName: string
  accountNumber: string
  accountHolder: string
}

export function getDepositAccount(): DepositAccount {
  return { bankName: DEPOSIT_BANK_NAME, accountNumber: DEPOSIT_ACCOUNT_NUMBER, accountHolder: DEPOSIT_ACCOUNT_HOLDER }
}
