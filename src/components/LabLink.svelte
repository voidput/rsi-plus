<script lang="ts">
  /**
   * Icon-only link to a ship's stats page on StarOrg Lab (`lib/lab.ts` builds the URL, null when the Lab has no page → renders nothing).
   * Goes right after `WikiLink`. Pass the catalog / RSI ship name, never a custom ship name — the tooltip and label show it.
   */
  import TipButton from './TipButton.svelte';
  import ChartColumn from '@lucide/svelte/icons/chart-column';
  import { cn } from '@/lib/utils';

  let { href, name, class: className = '' }: { href: string | null | undefined; name: string; class?: string } = $props();
  const label = $derived(`${name} stats on StarOrg Lab`);
</script>

{#if href}
  <TipButton variant="ghost" size="icon-xs" class={cn('text-muted-foreground hover:text-primary shrink-0 align-middle', className)} {href} target="_blank" rel="noopener" tip={label} aria-label={label}><ChartColumn /></TipButton>
{/if}
