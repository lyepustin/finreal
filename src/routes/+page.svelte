<script lang="ts">
  import FinancialDashboard from '$lib/components/FinancialDashboard.svelte';
  import AccountBalances from '$lib/components/AccountBalances.svelte';

  let { data } = $props();
</script>

<!-- Account Balances Section -->
<div>
  <AccountBalances
    initialBanks={data.home.banks}
    initialTotalBalance={data.home.totalBalance}
    initialError={data.home.bankError}
  />
</div>

<!-- Financial Dashboard Section -->
<div class="mt-1">
  <FinancialDashboard
    initialChartData={data.home.chartData}
    initialError={data.home.financialError}
  />
</div>
