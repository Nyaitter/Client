function accountId(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// undefined = old response without hierarchy; null = known unavailable parent.
export function accountParentId(account) {
    if (!account) return undefined;
    if (Object.hasOwn(account, 'imposter_parent_id')) return accountId(account.imposter_parent_id);
    const metadata = account.settings?.imposter;
    return metadata && Object.hasOwn(metadata, 'parent_id') ? accountId(metadata.parent_id) : undefined;
}

export function isImposterAccount(account) {
    return Boolean(account && (account.is_imposter || account.automatic_imposter
        || account.auth_provider === 'imposter' || account.account_provider === 'imposter'
        || accountParentId(account)));
}

export function accountHierarchyRows(accounts) {
    const roots = new Map();
    for (const account of accounts) {
        const id = accountId(account.id);
        if (id != null && !isImposterAccount(account)) roots.set(id, account);
    }
    const children = new Map(), attached = new Set();
    for (const account of accounts) {
        const parent = roots.get(accountParentId(account));
        if (!isImposterAccount(account) || !parent || accountId(account.id) === accountId(parent.id)) continue;
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(account);
        attached.add(account);
    }
    return accounts.flatMap(account => attached.has(account) ? [] : [
        { account, indented: false },
        ...(children.get(account) || []).map(child => ({ account: child, indented: true })),
    ]);
}
