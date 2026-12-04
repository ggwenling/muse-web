// Frankfurter v2 currencies with a CNY quote. Keeping a local snapshot makes writes work offline.
const supportedCurrencies = new Set(`
  AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT
  BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF
  CHF CLP CMD CNH CNY COP CRC CUP CVE CZK DJF DKK DOP
  DZD EGP ERN ETB EUR FJD FKP GBP GEL GGP GHS GIP GMD
  GNF GTQ GYD HKD HNL HTG HUF IDR ILS IMP INR IQD IRR
  ISK JEP JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD
  KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT
  MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR
  NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB
  RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN
  SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH
  UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF
  XPF YER ZAR ZMW ZWG
`.trim().split(/\s+/))

export function normalizeCurrencyCode(value: string): string {
  const code = value.trim().toUpperCase()
  return code === 'RMB' ? 'CNY' : code
}

export function isSupportedCurrency(code: string): boolean {
  return supportedCurrencies.has(code)
}
