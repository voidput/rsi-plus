<script lang="ts">
  import { nearView } from '@/lib/near-view';
  import Combobox from './Combobox.svelte';
  import Segmented from './Segmented.svelte';
  import { bg } from '@/lib/messages';
  import type { GameShip } from '@/lib/items';
  import { ccuTargets, ownedHulls } from '@/lib/owned-counts';
  import { useDeepLink } from '@/lib/deep-link.svelte';
  import { catalogItem, gameShipsItem, hangarItem, priceHistoryItem, saleHistoryItem, storeItemsItem, wishlistItem, type WishShip } from '@/lib/settings';
  import { lastSeen, PRICE_KIND_LABEL, runsOf, withArchive, type PriceHistory } from '@/lib/price-history';
  import { fetchStoreItems, isLimitedSku, isLimitedTime, isWarbondSku, lastSale, lowestOffer, matchShip, usd, type Catalog, type CatalogShip, type SaleHistory, type StoreItem } from '@/lib/store';
  import { insuranceOf, packOffersByShip, priceIndex, standaloneInsurance, type PackOffer } from '@/lib/bundle';
  import { cooldownLeft, cooldownMsg, cooldownReset } from '@/lib/cooldown';
  import { listingEntries } from '@/lib/storelog';
  import { saveStoreCopy } from '@/lib/storelog-save';
  import { applyFacets, SIZE_OPTIONS, STAGE_OPTIONS, stageOf, type Facet, type FacetValues, type RangeFacet } from '@/lib/facets';
  import FacetBar from './FacetBar.svelte';
  import SkeletonSwap from './SkeletonSwap.svelte';
  import { sortBy, type SortState } from '@/lib/sort';
  import SortTh from './SortTh.svelte';
  import Thumb from './Thumb.svelte';
  import Tag from './Tag.svelte';
  import HintBadge from './HintBadge.svelte';
  import LazyTip from './LazyTip.svelte';
  import TipButton from './TipButton.svelte';
  import LabLink from './LabLink.svelte';
  import WikiLink from './WikiLink.svelte';
  import { labShipUrl } from '@/lib/lab';
  import { wikiPageUrl } from '@/lib/wiki';
  import Empty from './Empty.svelte';
  import * as Alert from '@/components/ui/alert';
  import * as Card from '@/components/ui/card';
  import * as Table from '@/components/ui/table';
  import { Button } from '@/components/ui/button';
  import { Input } from '@/components/ui/input';
  import { cn } from '@/lib/utils';
  import { fmtDate, fmtDateTime } from '@/lib/dates';
  import { LINK_QUIET } from '@/lib/ui';
  import Star from '@lucide/svelte/icons/star';
  import FanNotice from './FanNotice.svelte';
  import CartButton from './CartButton.svelte';
  import CcuCartMenu from './CcuCartMenu.svelte';
  import OpenCartButton from './OpenCartButton.svelte';
  import { addStandalone } from '@/lib/cart';
  import { createCartLedger } from '@/lib/cart-ui.svelte';

  let cat = $state<Catalog | null>(null);
  let wish = $state<WishShip[]>([]);
  let hangar = $state<Awaited<ReturnType<typeof hangarItem.getValue>>>(null);
  let sales = $state<SaleHistory>({});
  let prices = $state<PriceHistory>({});
  let game = $state<GameShip[]>([]);
  /** Ships you own (from the hangar) → copies + insurance, keyed by catalog id. */
  const owned = $derived(ownedHulls(hangar?.pledges, game, cat?.ships ?? []));
  /** Hangar CCUs by target hull: holding a CCU to a ship counts as owning it (Owned facet, "CCU owned" tag). */
  const ccuTo = $derived(ccuTargets(hangar?.pledges, cat?.ships ?? []));
  const has = (id: number) => owned.has(id) || ccuTo.has(id);
  /** Browse's standalone-ship listings (already loaded by Browse / the poll — never fetched here). */
  let shipListings = $state<StoreItem[]>([]);
  /** Everything Browse's listing holds (packs and game packages grant hulls too). */
  let storeAll = $state<StoreItem[]>([]);
  const setListing = (v: { items?: StoreItem[] } | null) => ((shipListings = shipsOf(v)), (storeAll = v?.items ?? []));
  /** Catalog id → packs / game packages on sale that grant it, best share first (some hulls are sold only that way). */
  const packs = $derived(packOffersByShip(storeAll, priceIndex(storeAll, cat?.ships ?? [])));
  /** Standalone SKU id → its insurance ("LTI", "120 mo" …), from Browse's listing (unknown SKUs are left out). */
  const skuIns = $derived(standaloneInsurance(cat?.ships ?? [], storeAll));
  /** Catalog id → insurance you can buy it with right now: its standalones and the packs that grant it. */
  const insOnSale = $derived.by(() => {
    const m = new Map<number, Set<string>>();
    const put = (id: number, t: string | null) => t && m.set(id, (m.get(id) ?? new Set<string>()).add(t));
    for (const s of cat?.ships ?? []) for (const k of s.standalone) if (k.available) put(s.id, skuIns.get(k.id) ?? null);
    for (const [id, list] of packs) for (const o of list) put(id, insuranceOf(o.item));
    return m;
  });
  /** LTI first, then the longest term. */
  const insRank = (t: string) => (t === 'LTI' ? 1e6 : Number(/^(\d+) mo$/.exec(t)?.[1] ?? 0));
  const insValues = $derived([...new Set([...insOnSale.values()].flatMap((v) => [...v]))].sort((a, b) => insRank(b) - insRank(a) || a.localeCompare(b)));
  // ---- add a standalone ship or a pack to the RSI cart (same call as Browse; never retried, nothing paid). CCUs need a
  // from-ship RSI can't guess, so those go through *Plan CCU*. ----
  const cart = createCartLedger();
  const addOne = (sku: number) => cart.add(sku, () => addStandalone(sku, 1));
  /** Hulls you own (pledged or in-game) cheaper than `to`, most expensive first: what a CCU to it can start from. */
  const fromFor = (to: CatalogShip) =>
    [...owned.values()]
      .map((o) => o.ship)
      .filter((f) => !f.near && f.msrp > 0 && to.msrp > f.msrp && f.id !== to.id)
      .sort((a, b) => b.msrp - a.msrp);
  /** "Standard Edition" / "Warbond Edition": the SKU's own words, without the "Edition". */
  const skuWords = (t: string) => t.replace(/\s*edition\s*$/i, '').trim();
  const packTip = (s: CatalogShip, list: PackOffer[]) =>
    list
      .slice(0, 10)
      .map((o) => `${o.item.name} ${usd(o.item.discounted)}${o.hulls > 1 ? ` · ${o.hulls} hulls` : ''}${o.share != null && o.share < o.item.discounted ? ` · ≈ ${usd(o.share)} for the ${s.name}` : ''}${o.item.vip ? ' · Concierge' : ''}${o.item.warbond ? ' · warbond' : ''}`)
      .join('\n') + (list.length > 10 ? `\n… ${list.length - 10} more` : '') + '\nShare = the pack price split by each piece\'s separate price (MSRP for hulls).';
  const packHref = (o: PackOffer) => `#browse?${new URLSearchParams({ item: String(o.item.id), q: o.item.name })}`;
  const shipsOf = (v: { items?: StoreItem[] } | null) => (v?.items ?? []).filter((i) => i.category === 'ships');
  /** Catalog id → its standalone listings, matched by name. */
  const listingsById = $derived.by(() => {
    const m = new Map<number, StoreItem[]>();
    for (const it of shipListings) {
      const id = matchShip(it.name, cat?.ships ?? [])?.id;
      if (id != null) m.set(id, [...(m.get(id) ?? []), it]);
    }
    return m;
  });
  /** Catalog ids of hulls the Browse listing flags Concierge-only (`isVip`, only present on a Chairman's Club session). */
  const vipIds = $derived(new Set([...listingsById].filter(([, l]) => l.some((i) => i.vip)).map(([id]) => id)));
  /** Hulls whose standalone listing RSI marks Limited Time (the catalog API carries no ribbon). */
  const limitedIds = $derived(new Set([...listingsById].filter(([, l]) => l.some((i) => i.available && isLimitedTime(i))).map(([id]) => id)));
  let error = $state('');
  let loading = $state(false);
  let q = $state('');
  let maker = $state('');
  /** Default: hulls the store sells right now (a CCU to them or a standalone). `off` = the rest, `all` = every hull. */
  type Sale = 'sale' | 'off' | 'all';
  let sale = $state<Sale>('sale');
  /** Facet picks (offer, stage, size, owned, wishlist, MSRP). */
  /** Facets survive a reload (`localStorage`); a saved value for a facet that no longer exists is harmless. */
  const CATALOG_PREFS = 'rsiplus:catalog';
  const readFv = (): FacetValues => {
    try {
      return (JSON.parse(localStorage.getItem(CATALOG_PREFS) ?? '{}') as { fv?: FacetValues }).fv ?? {};
    } catch {
      return {};
    }
  };
  let fv = $state<FacetValues>(readFv());
  $effect(() => {
    try {
      localStorage.setItem(CATALOG_PREFS, JSON.stringify({ fv: $state.snapshot(fv) }));
    } catch {
      /* private mode */
    }
  });
  type Col = 'wish' | 'name' | 'msrp' | 'offer' | 'saving';
  let sort = $state<SortState<Col>>({ key: 'msrp', dir: 'asc' });
  /** `#store?ship=<id>&q=<hull>` (from Store changes): show that hull — every hull, no maker / kind cut, the search set to it — and flash it. */
  const deepLink = useDeepLink({
    hash: '#store',
    idParam: 'ship',
    elId: (id) => `ship-${id}`,
    apply: (query) => {
      sale = 'all';
      fv = {};
      maker = '';
      q = query ?? '';
    },
    rendered: () => shown,
  });

  $effect(() => {
    catalogItem.getValue().then((c) => (cat = c));
    wishlistItem.getValue().then((w) => (wish = w));
    gameShipsItem.getValue().then((g) => (game = g));
    hangarItem.getValue().then((h) => (hangar = h));
    saleHistoryItem.getValue().then((h) => (sales = h));
    priceHistoryItem.getValue().then(async (h) => (prices = await withArchive(h)));
    storeItemsItem.getValue().then(setListing);
    refresh(false);
    const offs = [catalogItem.watch((c) => (cat = c)), wishlistItem.watch((w) => (wish = w ?? [])), gameShipsItem.watch((g) => (game = g ?? [])), hangarItem.watch((h) => (hangar = h)), saleHistoryItem.watch((h) => (sales = h ?? {})), storeItemsItem.watch(setListing)];
    return () => offs.forEach((o) => o());
  });

  async function refresh(fresh: boolean) {
    const wait = fresh ? cooldownLeft('catalog') : 0;
    if (wait) return void (error = cooldownMsg(wait));
    loading = true;
    error = '';
    try {
      // Fresh = the button: the listing too (packs / game packages that grant hulls), else stale pack tags linger.
      const [c, v] = await Promise.all([bg({ type: 'catalog:get', fresh }), fresh ? fetchStoreItems() : null]);
      cat = c;
      if (v) {
        await storeItemsItem.setValue(v);
        await saveStoreCopy('listing', listingEntries(v), v.at).catch((e) => console.warn('[RSI+] store log', e));
      }
    } catch (e) {
      if (fresh) cooldownReset('catalog');
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  const wished = (id: number) => wish.some((w) => w.id === id);
  async function toggleWish(s: CatalogShip) {
    const cur = await wishlistItem.getValue();
    await wishlistItem.setValue(
      cur.some((w) => w.id === s.id) ? cur.filter((w) => w.id !== s.id) : [...cur, { id: s.id, name: s.name, lowest: lowestOffer(s)?.price ?? null }],
    );
  }

  const makers = $derived([...new Set((cat?.ships ?? []).map((s) => s.manufacturer).filter(Boolean))].sort());
  const warbondOf = (s: CatalogShip) => s.ccu.find((k) => isWarbondSku(k) && k.available);
  const onSale = (s: CatalogShip) => s.ccu.length > 0 || s.standalone.some((k) => k.available);
  /** On sale in any form, a pack that grants it included (the *On sale* filter). */
  const sold = (s: CatalogShip) => onSale(s) || packs.has(s.id);
  const saving = (s: CatalogShip) => {
    const o = lowestOffer(s);
    return o && s.msrp ? s.msrp - o.price : 0;
  };
  const hasSize = $derived((cat?.ships ?? []).some((s) => !!s.size));
  const facets = $derived.by((): Facet<CatalogShip>[] => [
    {
      id: 'offer',
      label: 'Offer',
      options: [
        { id: 'warbond', label: 'Warbond CCU', hint: 'A warbond CCU to it on sale (new money only)', test: (s) => !!warbondOf(s) },
        { id: 'standard', label: 'Standard CCU', hint: 'A non-warbond CCU to it on sale (store credit welcome)', test: (s) => s.ccu.some((k) => !isWarbondSku(k)) },
        { id: 'limited', label: 'Limited CCU', hint: 'A CCU RSI titles limited', test: (s) => s.ccu.some(isLimitedSku) },
        { id: 'limitedtime', label: 'Limited time', hint: 'RSI marks the standalone listing time-limited (from Browse)', test: (s) => limitedIds.has(s.id) },
        { id: 'standalone', label: 'Standalone', hint: 'The ship itself on sale', test: (s) => s.standalone.some((k) => k.available) },
        { id: 'pack', label: 'In a pack', hint: 'A pack or game package on sale grants it (from Browse) — some hulls are sold only that way', test: (s) => packs.has(s.id) },
        { id: 'packonly', label: 'Pack only', hint: 'Only a pack or game package grants it right now: no CCU, no standalone', test: (s) => packs.has(s.id) && !onSale(s) },
      ],
    },
    {
      id: 'insurance',
      label: 'Insurance',
      hint: 'Insurance on a standalone or pack you can buy now (from Browse). CCUs keep the insurance of the ship you upgrade.',
      multiple: true,
      options: insValues.map((t) => ({ id: t, label: t, hint: t === 'LTI' ? 'Lifetime insurance' : `${t} insurance`, test: (s: CatalogShip) => !!insOnSale.get(s.id)?.has(t) })),
    },
    { id: 'stage', label: 'Stage', options: STAGE_OPTIONS<CatalogShip>((s) => s.flyable) },
    ...(hasSize ? [{ id: 'size', label: 'Size', options: SIZE_OPTIONS<CatalogShip>((s) => s.size ?? '') }] : []),
    {
      id: 'owned',
      label: 'Owned',
      options: [
        { id: 'yes', label: `Ships I own`, hint: 'In your hangar (pledged or in-game), or a CCU to it is', test: (s) => has(s.id) },
        { id: 'no', label: "Ships I don't own", test: (s) => !has(s.id) },
      ],
    },
    { id: 'wish', label: 'Wishlist', options: [{ id: 'yes', label: '★ Wishlist', hint: 'Hulls you starred', test: (s) => wished(s.id) }] },
  ]);
  const ranges: RangeFacet<CatalogShip>[] = [{ id: 'msrp', label: 'MSRP', unit: 'usd', get: (s) => (s.msrp ? s.msrp / 100 : null) }];
  /** Sale + maker + search, before the facets (what the FacetBar counts). */
  const rows = $derived.by(() => {
    const query = q.trim().toLowerCase();
    return (cat?.ships ?? []).filter(
      (s) => (sale === 'all' || (sale === 'sale') === sold(s)) && (!maker || s.manufacturer === maker) && (!query || `${s.name} ${s.manufacturer} ${s.focus}`.toLowerCase().includes(query)),
    );
  });
  const shown = $derived.by(() => {
    const list = applyFacets(rows, facets, fv, ranges);
    const byName = [...list].sort((a, b) => a.name.localeCompare(b.name)); // tie order
    return sortBy(byName, sort, {
      wish: (s) => wished(s.id),
      name: (s) => s.name,
      msrp: (s) => s.msrp || null,
      offer: (s) => lowestOffer(s)?.price ?? null,
      saving: (s) => saving(s) || null,
    });
  });
  /** Rows on screen: first 40 with the click, 40 more a frame — *All hulls* (240 rows) blocked for ~250 ms in one go. */
  let budget = $derived.by(() => (void shown, 40));
  /** The "more loading" line is near the viewport (`lib/near-view.ts`): rows grow only then. */
  let near = $state(true);
  $effect(() => {
    if (budget >= shown.length || !near) return;
    const t = setTimeout(() => (budget += 40), 16);
    return () => clearTimeout(t);
  });
  const onSaleCount = $derived((cat?.ships ?? []).filter(sold).length);
  const SALE = $derived<{ id: Sale; label: string; hint: string }[]>([
    { id: 'sale', label: `On sale · ${onSaleCount}`, hint: 'Hulls the store sells right now: a CCU to them, a standalone, or a pack that grants them' },
    { id: 'off', label: `Not on sale · ${(cat?.ships.length ?? 0) - onSaleCount}`, hint: "Hulls with nothing on sale now — Plan CCU still works for them (Plan ahead), with the last date RSI+ saw them on sale" },
    { id: 'all', label: `All hulls · ${cat?.ships.length ?? 0}`, hint: 'Every hull in the catalog' },
  ]);
</script>

<Card.Root>
  <Card.Header>
    <Card.Description>
      {cat ? `What the pledge store sells right now — ${onSaleCount} of ${cat.ships.length} hulls · prices from ${fmtDateTime(cat.at)}` : loading ? 'Loading…' : ''}
      · ★ wishlist alerts when a warbond / sale price appears (checked every 30 min) · <em>Not on sale</em> lists the rest; <em>Plan CCU</em> works for those too (Plan ahead)
    </Card.Description>
    <Card.Action class="flex flex-wrap items-center gap-2">
      <OpenCartButton count={cart.added} total={cart.snapshot?.qty ?? null} />
      <TipButton variant="outline" href="#paint-rebuy" tip="Melt paints you own and buy them back together with RSI's multi-paint discount — best value per cart size">Paint rebuy value →</TipButton>
      <Button variant="outline" disabled={loading} onclick={() => refresh(true)}>{loading ? 'Loading…' : 'Refresh prices'}</Button>
    </Card.Action>
  </Card.Header>
  <Card.Content class="grid gap-3">
    <FanNotice variant="store" />
    {#if error}<Alert.Root variant="destructive"><Alert.Description>{error}</Alert.Description></Alert.Root>{/if}
    <div class="flex flex-wrap items-center gap-2">
      <Segmented options={SALE} bind:value={sale} ariaLabel="On sale" />
    </div>
    <FacetBar {facets} {ranges} {rows} shown={shown.length} bind:values={fv} primary={['offer', 'insurance', 'stage', 'size']} hideEmpty>
      <Input class="w-60" placeholder="Search ship, maker, role" bind:value={q} aria-label="Search ships" />
      <div class="w-[220px]"><Combobox options={makers.map((m) => ({ value: m, label: m }))} value={maker || null} onpick={(v) => (maker = v ?? '')} ariaLabel="Manufacturer" placeholder="All makers" /></div>
    </FacetBar>
    <SkeletonSwap ready={!!cat || !loading} lines={8} lineHeight={44} label="Listings">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <SortTh key="wish" bind:sort firstDir="desc">★</SortTh>
          <SortTh key="name" bind:sort>Ship</SortTh>
          <SortTh key="msrp" bind:sort numeric>MSRP</SortTh>
          <SortTh key="offer" bind:sort>On sale</SortTh>
          <SortTh key="saving" bind:sort firstDir="desc" numeric>Under MSRP</SortTh>
          <Table.Head><span class="sr-only">Actions</span></Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each shown.slice(0, budget) as s (s.id)}
          {@const wb = warbondOf(s)}
          {@const on = wished(s.id)}
          <Table.Row id={`ship-${s.id}`} class={cn(deepLink.flash === s.id && 'bg-primary/10')}>
            <Table.Cell>
              <Button variant="ghost" size="icon-sm" class={on ? 'text-warning' : 'text-muted-foreground'} onclick={() => toggleWish(s)} aria-label="Wishlist" aria-pressed={on}>
                <Star class={cn('size-[17px]', on && 'fill-current')} />
              </Button>
            </Table.Cell>
            <Table.Cell>
              <div class="flex items-center gap-2.5">
                <Thumb src={s.thumb} name={s.name} width={64} height={36} />
                <div class="grid gap-0.5">
                  <div class="flex items-center gap-0.5"><a class={LINK_QUIET} href={s.link} target="_blank" rel="noopener"><strong>{s.name}</strong></a><WikiLink href={wikiPageUrl(s.name)} name={s.name} /><LabLink href={labShipUrl(s.name)} name={s.name} /></div>
                  <div class="text-muted-foreground text-[11px]">{s.manufacturer} · {s.focus} · {s.flyable}</div>
                  {#if vipIds.has(s.id) || stageOf(s.flyable) !== 'ready' || s.size}
                    <div class="flex flex-wrap gap-1">
                      {#if stageOf(s.flyable) !== 'ready'}<Tag kind="stage" value={s.flyable} />{/if}
                      {#if s.size}<Tag kind="size" value={s.size} />{/if}
                      {#if vipIds.has(s.id)}<Tag kind="concierge" hint="The store lists this hull for Concierge members only" />{/if}
                    </div>
                  {/if}
                  {#if owned.get(s.id)}
                    {@const o = owned.get(s.id)!}
                    <div class="flex flex-wrap gap-1">
                      <Tag kind="owned" count={o.count} label={`owned ×${o.count}${o.game ? ` (${o.game === o.count ? '' : `${o.game} `}in-game)` : ''}`} />
                      {#each o.insurance as i (i)}<Tag kind="insurance" value={i} />{/each}
                    </div>
                  {:else if ccuTo.get(s.id)}
                    {@const c = ccuTo.get(s.id)!}
                    <div class="flex flex-wrap gap-1"><Tag kind="owned" label={`CCU owned${c > 1 ? ` ×${c}` : ''}`} hint="You hold a CCU to this hull in your hangar" /></div>
                  {/if}
                </div>
              </div>
            </Table.Cell>
            <Table.Cell class="text-right tabular-nums">{s.msrp ? usd(s.msrp) : '—'}</Table.Cell>
            <Table.Cell class="whitespace-normal">
              <div class="flex flex-wrap gap-1">
                {#if wb}<span class="inline-flex items-center gap-0.5"><Tag kind="warbond" label={`CCU · Warbond ${usd(wb.price)}${wb.stock != null ? ` · ${wb.stock} left` : ''}`} hint="A warbond CCU to this hull (new money only, no store credit). The price is the hull's value: a CCU costs it minus the ship you upgrade from." /><CcuCartMenu to={s} sku={wb} from={fromFor(s)} {cart} label={`Warbond CCU to ${s.name}`} />{#if isLimitedSku(wb)}<Tag kind="limited" size="xs" class="self-center" hint="RSI titles this CCU limited" />{/if}</span>{/if}
                {#each s.ccu.filter((k) => k !== wb) as k (k.id)}<span class="inline-flex items-center gap-0.5"><Tag kind="sale" label={`CCU · ${skuWords(k.title) || 'Standard'} ${usd(k.price)}`} hint="A CCU to this hull. The price is the hull's value: a CCU costs it minus the ship you upgrade from." /><CcuCartMenu to={s} sku={k} from={fromFor(s)} {cart} label={`${skuWords(k.title) || 'Standard'} CCU to ${s.name}`} />{#if isLimitedSku(k)}<Tag kind="limited" size="xs" class="self-center" hint="RSI titles this CCU limited" />{/if}</span>{/each}
                {#each s.standalone.filter((k) => k.available) as k (k.id)}
                  <span class="inline-flex items-center gap-0.5"><Tag kind="sale" label={`Standalone${k.title && !/^standalone/i.test(k.title) ? ` · ${skuWords(k.title)}` : ''} ${usd(k.price)}`} hint="The ship itself, as a new pledge" />{#if skuIns.get(k.id)}<Tag kind="insurance" value={skuIns.get(k.id)!} size="xs" class="self-center" />{/if}<CartButton state={cart.of(k.id)} inCart={cart.qtyOf(k.id)} onadd={() => addOne(k.id)} name={`${s.name} (${k.title || 'standalone'})`} available={k.available} hint={`Add the ${s.name} standalone (${usd(k.price)}) to your RSI cart (nothing is paid)`} /></span>
                {/each}
                {#if limitedIds.has(s.id)}<Tag kind="limited" size="xs" class="self-center" hint="RSI marks the standalone listing time-limited (from Browse)" />{/if}
                {#if packs.get(s.id)?.length}
                  {@const list = packs.get(s.id)!}
                  <!-- What you pay: the cheapest pack's own price (the per-hull share is in the tooltip). -->
                  {@const o = [...list].sort((a, b) => a.item.discounted - b.item.discounted)[0]!}
                  <span class="inline-flex items-center gap-0.5">
                    <a href={packHref(o)} class="no-underline" title={packTip(s, list)}>
                      <Tag kind="sale" label={`${onSale(s) ? 'In' : 'Only in'} ${list.length > 1 ? `${list.length} packs: from` : 'a pack:'} ${usd(o.item.discounted)}`} hint={null} />
                    </a>
                    <CartButton state={cart.of(o.item.id)} inCart={cart.qtyOf(o.item.id)} onadd={() => addOne(o.item.id)} name={o.item.name} available={o.item.available} hint={`Add ${list.length > 1 ? 'the cheapest of these packs, ' : ''}${o.item.name} (${usd(o.item.discounted)}), to your RSI cart (nothing is paid)${list.length > 1 ? '. The others: open the tag.' : ''}`} />
                  </span>
                {/if}
                {#if !sold(s)}
                  {@const t = lastSale(sales, s.id)}
                  {@const was = lastSeen(prices, s.id, ['ccu-wb', 'ccu', 'ship-wb', 'ship'])}
                  <LazyTip tip={t ? 'Last seen on sale by RSI+ (history starts when it was installed)' : "Not seen on sale since RSI+ was installed — ships come back at IAE (November), Invictus (May) or the maker's showcase"}>
                    {#snippet trigger({ props })}<button type="button" {...props} class="text-muted-foreground cursor-default text-[11px]">not on sale{t ? ` · last ${fmtDate(t)}` : ''}</button>{/snippet}
                  </LazyTip>
                  {#if was}
                    <LazyTip tip={runsOf(prices, s.id).slice(0, 12).map((r) => `${PRICE_KIND_LABEL[r.kind]} ${usd(r.p)} · ${fmtDate(r.from)}${r.to - r.from > 86_400_000 ? ` to ${fmtDate(r.to)}` : ''}${r.src ? ` · ${r.src}` : ''}`).join('\n')}>
                      {#snippet trigger({ props })}<button type="button" {...props} class="text-muted-foreground cursor-help text-[11px]">· was {PRICE_KIND_LABEL[was.kind]} {usd(was.p)}</button>{/snippet}
                    </LazyTip>
                  {/if}
                {/if}
              </div>
            </Table.Cell>
            <Table.Cell class="text-right whitespace-nowrap tabular-nums">
              {#if saving(s) > 0}
                {@const o = lowestOffer(s)!}
                <HintBadge variant="success-soft" hint={`${usd(s.msrp)} MSRP, cheapest offer now ${o.title} at ${usd(o.price)}`}>−{usd(saving(s))}</HintBadge>
              {:else}<span class="text-muted-foreground">—</span>{/if}
            </Table.Cell>
            <Table.Cell class="text-right">
              <Button variant="outline" size="xs" href={`#ccu?to=${s.id}${onSale(s) ? '' : '&ahead=1'}`}>Plan CCU</Button>
            </Table.Cell>
          </Table.Row>
        {/each}
        {#if budget < shown.length}
          <Table.Row><Table.Cell colspan={6} class="text-muted-foreground text-xs"><span use:nearView={(v) => (near = v)}>… {shown.length - budget} more below</span></Table.Cell></Table.Row>
        {:else if !shown.length}
          <Empty colspan={6}>{loading ? 'Loading…' : cat ? 'Nothing matches.' : 'No catalog yet — Refresh prices reads it.'}</Empty>
        {/if}
      </Table.Body>
    </Table.Root>
    </SkeletonSwap>
  </Card.Content>
</Card.Root>
