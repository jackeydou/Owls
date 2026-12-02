/** Copy for App Store sales reports, vendor numbers, and status notifications. */
export const appStoreReportsEn = {
  'appStore.sales.title': 'Sales',
  'appStore.sales.range': 'Last 7 days',
  'appStore.sales.loading': 'Loading sales reports…',
  'appStore.sales.downloads': 'Downloads',
  'appStore.sales.updates': 'Updates',
  'appStore.sales.redownloads': 'Redownloads',
  'appStore.sales.purchases': 'In-app purchases',
  'appStore.sales.proceeds': 'Proceeds',
  'appStore.sales.noProceeds': 'None',
  'appStore.sales.barLabel_one': '{{date}}: {{count}} download',
  'appStore.sales.barLabel_other': '{{date}}: {{count}} downloads',
  'appStore.sales.barMissing': '{{date}}: no report yet',
  'appStore.sales.missingDays_one':
    'Apple hasn’t published {{count}} of these days yet. Daily reports usually arrive the next day.',
  'appStore.sales.missingDays_other':
    'Apple hasn’t published {{count}} of these days yet. Daily reports usually arrive the next day.',
  'appStore.sales.addVendor': 'Add vendor number',
  'appStore.vendor.value': 'Vendor number {{number}}',
  'appStore.vendor.none': 'No vendor number',
  'appStore.vendor.add': 'Add',
  'appStore.vendor.edit': 'Change',
  'appStore.vendor.label': 'Vendor number',
  'appStore.vendor.placeholder': 'Vendor number',
  'appStore.vendor.save': 'Save',
  'appStore.vendor.help':
    'Sales reports need it. Find it in App Store Connect under Payments and Financial Reports, next to your team’s name. The key needs the Sales, Finance, or Admin role.',
  'appStore.project.notify': 'Notify me about changes',
  'appStore.project.notifyHelp':
    'A notification when a build finishes processing, a version’s review status changes, or a 1–2 star review arrives. Checked every 5 minutes while Owlto is open.',
  'appStore.tabNews': 'New App Store updates',
  'errors.asc_vendor_missing':
    'Sales reports need this account’s vendor number. Add it in Settings → App Store Connect.'
}

export const appStoreReportsZh: Record<keyof typeof appStoreReportsEn, string> = {
  'appStore.sales.title': '销售',
  'appStore.sales.range': '最近 7 天',
  'appStore.sales.loading': '正在加载销售报表…',
  'appStore.sales.downloads': '下载',
  'appStore.sales.updates': '更新',
  'appStore.sales.redownloads': '重新下载',
  'appStore.sales.purchases': 'App 内购买',
  'appStore.sales.proceeds': '收入',
  'appStore.sales.noProceeds': '无',
  'appStore.sales.barLabel_one': '{{date}}：{{count}} 次下载',
  'appStore.sales.barLabel_other': '{{date}}：{{count}} 次下载',
  'appStore.sales.barMissing': '{{date}}：还没有报表',
  'appStore.sales.missingDays_one': '其中 {{count}} 天 Apple 还没出报表，日报一般第二天才有。',
  'appStore.sales.missingDays_other': '其中 {{count}} 天 Apple 还没出报表，日报一般第二天才有。',
  'appStore.sales.addVendor': '添加 Vendor Number',
  'appStore.vendor.value': 'Vendor Number {{number}}',
  'appStore.vendor.none': '未设置 Vendor Number',
  'appStore.vendor.add': '添加',
  'appStore.vendor.edit': '修改',
  'appStore.vendor.label': 'Vendor Number',
  'appStore.vendor.placeholder': 'Vendor Number',
  'appStore.vendor.save': '保存',
  'appStore.vendor.help':
    '销售报表需要它。在 App Store Connect 的「付款和财务报告」页面、团队名称旁边可以找到。密钥需要「销售」「财务」或「管理」角色。',
  'appStore.project.notify': '有变化时通知我',
  'appStore.project.notifyHelp':
    '构建处理完、版本审核状态变化、收到 1–2 星评价时发系统通知。Owlto 开着时每 5 分钟检查一次。',
  'appStore.tabNews': 'App Store 有新动态',
  'errors.asc_vendor_missing':
    '销售报表需要这个账号的 Vendor Number，请在 设置 → App Store Connect 里添加。'
}
