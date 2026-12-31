// Joyo Pro in the store builds (App Store or Google Play): what it adds, the store's prices for both plans, subscribe, restore, manage, and the
// subscription terms App Review asks for (3.1.2: title, length, price, auto-renewal, Terms of Use and Privacy links).
// The sideloaded APK and the web never open this screen: Joyo Pro is bought in JoyoRogo there.

import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { Linking, View } from "react-native";

import { useMe } from "@/components/data";
import { Button, Card, ErrorState, Pill, Row, Screen, SkeletonCard, Text } from "@/components/ui";
import { allProductsLoaded } from "@/src/lib/apple-products";
import { planLine } from "@/src/lib/billing";
import { errorMessage } from "@/src/lib/errors";
import { orpc } from "@/src/lib/orpc";
import { STORE_COPY, openStoreSubscriptions, storeIapAvailable, useStoreProducts, useStorePurchase, useStoreRestore, type StorePlan } from "@/src/lib/store-iap";
import { toast } from "@/src/lib/toast";

const BENEFITS = [
  "Unlimited bank statement imports, several at once",
  "Import statements by email",
  "Joyo AI without the daily limit of Free",
  "Unlimited receipt scans and claim reports",
  "Save plans and scenarios",
  "Up to 6 people in your household",
  "The Claude connector (MCP)",
  "The same Joyo Pro works in JoyoRogo and JoyoFit",
];

const PERIOD: Record<StorePlan, { title: string; per: string }> = {
  monthly: { title: "Monthly", per: "month" },
  yearly: { title: "Yearly", per: "year" },
};

export default function JoyoProScreen() {
  const status = useQuery(orpc.billing.status.queryOptions());
  const products = useStoreProducts();
  const buy = useStorePurchase();
  const restore = useStoreRestore();
  const isPro = status.data?.plan === "pro";
  const isDemo = useMe()?.demo === true;

  // Opening the screen again asks the store again when a plan was missing (the answer is only cached when complete).
  const productsRef = useRef(products);
  productsRef.current = products;
  useFocusEffect(
    useCallback(() => {
      const q = productsRef.current;
      if (storeIapAvailable && !q.isFetching && q.data && !allProductsLoaded(q.data)) void q.refetch();
    }, []),
  );

  function subscribe(plan: StorePlan) {
    buy.mutate(plan, {
      onSuccess: (r) => {
        if (r !== "cancelled") toast.success("Joyo Pro is on. Thank you!");
      },
      onError: (e) => toast.error("Couldn't finish the purchase", errorMessage(e)),
    });
  }

  function onRestore() {
    restore.mutate(undefined, {
      onSuccess: (s) => {
        if (s.accepted > 0) toast.success("Purchases restored");
        else if (s.rejected > 0) toast.error(`This ${STORE_COPY.account}'s subscription belongs to another Joyo account`);
        else toast.success(`No active Joyo Pro subscription on this ${STORE_COPY.account}`);
      },
      onError: (e) => toast.error("Couldn't restore", errorMessage(e)),
    });
  }

  return (
    <Screen>
      <Card title="Joyo Pro" action={status.data ? <Pill label={isPro ? "Pro" : "Free"} tone={isPro ? "primary" : "muted"} /> : undefined}>
        {status.isPending ? <SkeletonCard lines={1} /> : status.data ? <Text>{planLine(status.data)}</Text> : null}
        <View style={{ gap: 6 }}>
          {BENEFITS.map((b) => (
            <Text key={b} variant="caption">• {b}</Text>
          ))}
        </View>
      </Card>

      {isDemo ? (
        <Card tone="muted">
          <Text variant="caption">
            This demo account already has every Joyo Pro feature, so the whole app can be tried. {STORE_COPY.demo}
          </Text>
        </Card>
      ) : null}

      {!storeIapAvailable ? (
        <Card>
          <Text tone="muted">In-App Purchase is not available on this device.</Text>
        </Card>
      ) : products.isPending ? (
        <Card>
          <Text variant="caption" tone="muted">Loading the prices from {STORE_COPY.store}…</Text>
          <SkeletonCard lines={3} />
        </Card>
      ) : products.isError ? (
        <ErrorState error={products.error} onRetry={() => void products.refetch()} compact />
      ) : (
        <>
          {(["yearly", "monthly"] as const).map((plan) => {
            const p = products.data?.[plan];
            return (
              <Card key={plan} title={`Joyo Pro ${PERIOD[plan].title}`} subtitle={p ? `${p.displayPrice} per ${PERIOD[plan].per}, renews automatically` : `Loading the price from ${STORE_COPY.store}…`}>
                {p ? (
                  <Button
                    title={`Subscribe for ${p.displayPrice} / ${PERIOD[plan].per}`}
                    variant={plan === "yearly" ? "primary" : "secondary"}
                    disabled={buy.isPending}
                    loading={buy.isPending && buy.variables === plan}
                    onPress={() => subscribe(plan)}
                  />
                ) : (
                  <Button title="Try again" icon="refresh-outline" variant="outline" loading={products.isFetching} onPress={() => void products.refetch()} />
                )}
              </Card>
            );
          })}
          {!allProductsLoaded(products.data) && !products.isFetching ? (
            <Text variant="caption" tone="muted">{STORE_COPY.store === "Google Play" ? "Google Play" : "The App Store"} did not answer with this plan yet. Check the connection, then tap Try again.</Text>
          ) : null}
        </>
      )}

      {storeIapAvailable ? (
        <Row>
          <Button title="Restore purchases" variant="ghost" small flex loading={restore.isPending} onPress={onRestore} />
          <Button title="Manage subscription" variant="ghost" small flex onPress={() => void openStoreSubscriptions()} />
        </Row>
      ) : null}

      <Text variant="caption" tone="muted">
        {STORE_COPY.terms} Joyo Pro belongs to your Joyo account, so
        it also works when you sign in on other devices.
      </Text>
      <Row>
        <Button title="Terms of Use" variant="ghost" small flex onPress={() => void Linking.openURL(STORE_COPY.termsUrl)} />
        <Button title="Privacy Policy" variant="ghost" small flex onPress={() => void Linking.openURL("https://arto.joyorogo.com/privasi")} />
      </Row>
      {status.isError ? <Text variant="caption" tone="destructive">{errorMessage(status.error)}</Text> : null}
    </Screen>
  );
}
