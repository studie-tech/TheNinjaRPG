"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useFormState } from "react-hook-form";
import type { z } from "zod";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { NumberInput } from "@/components/ui/number-input";
import Loader from "@/layout/Loader";
import { WAR_RULE_ENABLED_LABEL, WAR_RULE_GROUPS } from "@/libs/objectiveWar";
import { showMutationToast } from "@/libs/toast";
import { defaultWarRules, warRulesSchema } from "@/validators/war";

/** Edit staff settings for future approvals; active wars retain their saved rules. */
export const WarRulesForm = () => {
  const [message, setMessage] = useState("");
  const { data, isPending, isFetching, refetch } = api.war.getRules.useQuery();
  const utils = api.useUtils();
  const form = useForm<
    z.input<typeof warRulesSchema>,
    unknown,
    z.output<typeof warRulesSchema>
  >({
    defaultValues: defaultWarRules,
    values: data,
    resetOptions: { keepDirtyValues: true, keepDirty: true },
    resolver: zodResolver(warRulesSchema),
  });
  const { isDirty } = useFormState({ control: form.control });
  const mutation = api.war.setRules.useMutation({
    onSuccess: (result, values) => {
      setMessage(result.message);
      showMutationToast(result, { hideSuccess: true, hideError: true });
      if (result.success) {
        form.reset(values, { keepDirtyValues: false, keepDirty: false });
        void utils.war.getRules.invalidate();
        if (values.objectiveDamage !== data?.objectiveDamage) {
          void utils.war.getWorldWarRules.invalidate();
        }
      }
    },
    onError: (error) => setMessage(error.message),
  });
  return (
    <section className="space-y-3">
      <h3 className="font-semibold text-lg">Village war settings</h3>
      <p className="mb-3 text-muted-foreground text-sm">
        Rules are frozen when elders approve a declaration. Existing wars keep their
        rules.
      </p>
      {isPending ? (
        <Loader explanation="Loading village war settings" />
      ) : !data ? (
        <div role="alert" className="space-y-2">
          <p>Could not load village war settings.</p>
          <Button onClick={() => void refetch()} disabled={isFetching}>
            Try again
          </Button>
        </div>
      ) : (
        <Form {...form}>
          <form
            className="space-y-3"
            onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          >
            <fieldset disabled={mutation.isPending} className="space-y-4">
              <FormField
                control={form.control}
                name="enabled"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2 space-y-0">
                    <FormControl>
                      <Checkbox
                        ref={field.ref}
                        name={field.name}
                        onBlur={field.onBlur}
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <FormLabel>{WAR_RULE_ENABLED_LABEL}</FormLabel>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {WAR_RULE_GROUPS.map((group) => (
                <div key={group.label} className="space-y-2">
                  <h4 className="font-semibold text-sm">{group.label}</h4>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {group.fields.map(({ name, label }) => (
                      <FormField
                        key={name}
                        control={form.control}
                        name={name}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs">{label}</FormLabel>
                            <FormControl>
                              <NumberInput
                                {...field}
                                min={warRulesSchema.shape[name].minValue ?? undefined}
                                max={warRulesSchema.shape[name].maxValue ?? undefined}
                                onValueChange={field.onChange}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    ))}
                  </div>
                </div>
              ))}
              {message && (
                <p role="status" className="text-sm">
                  {message}
                </p>
              )}
              <Button disabled={mutation.isPending || !isDirty} type="submit">
                {mutation.isPending ? "Saving..." : "Save war settings"}
              </Button>
            </fieldset>
          </form>
        </Form>
      )}
    </section>
  );
};
