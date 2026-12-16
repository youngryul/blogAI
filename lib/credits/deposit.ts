import "server-only"

export interface DepositAccount {
  bankName: string
  accountNumber: string
  accountHolder: string
}

/** 무통장 입금 계좌. 환경 변수로만 설정한다 (저장소에 계좌번호를 남기지 않기 위해) */
export function getDepositAccount(): DepositAccount | null {
  const bankName = process.env.DEPOSIT_BANK_NAME?.trim()
  const accountNumber = process.env.DEPOSIT_ACCOUNT_NUMBER?.trim()
  const accountHolder = process.env.DEPOSIT_ACCOUNT_HOLDER?.trim() ?? ""
  if (!bankName || !accountNumber) return null
  return { bankName, accountNumber, accountHolder }
}
