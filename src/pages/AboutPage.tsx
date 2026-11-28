import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Hotel,
  MapPin,
  Navigation,
  ShieldCheck,
  Smartphone,
  Zap,
} from 'lucide-react';
import { AnimatedCounter } from '@/components/AnimatedCounter';
import { Button } from '@/components/ui/button';
import stats from '@/data/network-stats.generated.json';
import { useDynamicSeo } from '@/lib/dynamicSeo';

const snapshotDate = new Date(stats.generatedAt).toLocaleDateString('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const pillars = [
  {
    icon: MapPin,
    title: 'Discover the network',
    body: 'Search real public charging stations across India, compare connector types, see road distances, photos and driver reports, then get directions with one tap.',
  },
  {
    icon: Smartphone,
    title: 'Charge with the right app',
    body: 'Station records show the provider and source link, so you can open the charging app or network that actually serves the charger — not a guessed brand.',
  },
  {
    icon: Hotel,
    title: 'Plan the whole stop',
    body: 'Find hotels and stays near a charger, with an honest distinction between charging on site and charging nearby. Explore the places around the plug before you arrive.',
  },
  {
    icon: ShieldCheck,
    title: 'Trust the evidence',
    body: 'Every claim stays tied to a source: official property evidence for on-site charging, real nearby chargers for proximity, and community reports for lived experience.',
  },
];

const AboutPage: React.FC = () => {
  useDynamicSeo({
    title: 'About Ampo | Mapping India’s growing EV charging network',
    description:
      'Ampo helps drivers discover India’s growing EV charging network, the apps that operate it, and the hotels and venues that make each stop useful.',
    canonical: '/about/',
    ogTitle: 'About Ampo — EV charging, made discoverable',
    ogDescription:
      'Real chargers, honest evidence, and the services around them — from charging apps to hotels and venues near the plug.',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      name: 'About Ampo',
      url: 'https://ampo.vercel.app/about/',
      description:
        'Ampo enables easy discovery of India’s growing EV network and connects drivers to the services around chargers.',
      publisher: { '@type': 'Organization', name: 'Ampo' },
    },
  });

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <section className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
          About Ampo
        </p>
        <h1 className="mt-2 text-3xl font-bold leading-tight tracking-tight text-foreground sm:text-5xl">
          Make India’s growing EV network easy to find — and easy to build around.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Ampo is an EV station finder built for the way trips actually happen. We map real public
          chargers, show the apps and providers that operate them, and surface the hotels and venues
          that make a charging stop useful — so discovery turns into a plan.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/">
              <Navigation className="mr-2 h-4 w-4" aria-hidden="true" />
              Find chargers
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link to="/hotels/">
              <Hotel className="mr-2 h-4 w-4" aria-hidden="true" />
              Find stays near chargers
            </Link>
          </Button>
        </div>
      </section>

      <section className="mt-12" aria-labelledby="network-numbers">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="network-numbers" className="text-xl font-semibold text-foreground sm:text-2xl">
              The network, in numbers
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Counters animate on every visit from Ampo’s latest build-time snapshot.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">Snapshot: {snapshotDate}</p>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <AnimatedCounter
            value={stats.stations}
            label="EV stations mapped"
            description="Public charging locations across India."
          />
          <AnimatedCounter
            value={stats.chargerUnits}
            label="Chargers enlisted"
            description="Individual charger units recorded at those stations."
          />
          <AnimatedCounter
            value={stats.connectors}
            label="Connectors mapped"
            description="Filter by the plug your vehicle actually uses."
          />
          <AnimatedCounter
            value={stats.hotels}
            label="Stays near chargers"
            description={`Indexed across ${stats.areas} areas, with honest on-site or nearby evidence.`}
          />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Station records come from the public BEE charging-station dataset, Google Places and real
          community reports. Hotel rows come from exact Google Places and official property sources;
          proximity alone is never presented as on-site charging.
        </p>
      </section>

      <section className="mt-14" aria-labelledby="mission">
        <h2 id="mission" className="text-xl font-semibold text-foreground sm:text-2xl">
          What we’re enabling
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Our mission is to turn a fast-growing, fragmented charging network into one discoverable
          map — and to connect each charger with the services around it.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {pillars.map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="text-base font-semibold text-foreground">{title}</h3>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-14 rounded-2xl bg-emerald-50 p-6 dark:bg-emerald-950/40 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
              <Zap className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-lg font-semibold">Built around the plug</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-emerald-900/80 dark:text-emerald-100/80">
              From the charger itself to the app that starts it, the hotel that hosts it, and the
              venue beside it — Ampo connects the whole stop, not just the pin.
            </p>
          </div>
          <Button asChild variant="default" className="shrink-0">
            <Link to="/hotels/">
              <Building2 className="mr-2 h-4 w-4" aria-hidden="true" />
              Explore stays
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>
    </main>
  );
};

export default AboutPage;
