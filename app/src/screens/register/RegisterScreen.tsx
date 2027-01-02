"use client";

import { useClerk } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import React, { useEffect, useState } from "react";
import { type UseFormReturn, useForm, useFormState, useWatch } from "react-hook-form";
import type { z } from "zod";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { IMG_WALLPAPER_HORIZON } from "@/drizzle/constants";
import { useCharacterFeatureOptions } from "@/hooks/characterSprites";
import { useNavigationRouter } from "@/hooks/navigation";
import { resetCharacterPresentation } from "@/hooks/useActivityDock";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useApplyLayoutChoice } from "@/hooks/useGameLayout";
import { CharacterFeatureFields } from "@/layout/CharacterFeatureFields";
import { CharacterPreview } from "@/layout/CharacterPreview";
import { ActionSelector } from "@/layout/CombatActions";
import ContentBox from "@/layout/ContentBox";
import { FormErrorSummary } from "@/layout/FormErrorSummary";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { StarterClothingFields } from "@/layout/StarterClothingFields";
import {
  markAdClickLinked,
  readMarketingConsent,
  readStoredAdClick,
} from "@/libs/campaignSource";
import { trackConversion } from "@/libs/conversionTracking";
import { effectRows, effectText } from "@/libs/itemStats";
import { readMetaTracking } from "@/libs/metaTracking";
import {
  firstInvalidRegistrationStep,
  registrationStepReadiness,
} from "@/libs/registration";
import { claimFirstSessionReplay } from "@/libs/sessionReplayRecorder";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { getRandomElement } from "@/utils/array";
import { isRetryableTrpcError } from "@/utils/error";
import { secureRandomInt } from "@/utils/math";
import { safeLocalStorageGetItem } from "@/utils/storage";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";
import {
  colors,
  eyeColors,
  genders,
  type RegistrationSchema,
  registrationSchema,
  skin_colors,
} from "@/validators/register";
import {
  defaultSpriteAccessories,
  starterClothingPalettes,
} from "@/validators/spriteWardrobe";

/**
 * Wrapper component that handles the loading state and authenticated user redirect.
 * This separation ensures consistent hook counts in the form component.
 */
export function RegisterScreen() {
  const router = useNavigationRouter();
  const utils = api.useUtils();
  const {
    data: userData,
    status: userStatus,
    isClerkLoaded,
    isSignedIn,
  } = useUserDataSelector((profile) => ({ userId: profile.userId }));

  // Redirect authenticated users away from register page
  useEffect(() => {
    if (isClerkLoaded && !isSignedIn) {
      void router.replace("/login");
    } else if (userStatus === "success" && userData) {
      void router.replace("/travel");
    }
  }, [router, userStatus, userData, isClerkLoaded, isSignedIn]);

  // Show loader while checking auth status or if user is authenticated
  const isLoading =
    !isClerkLoaded ||
    !isSignedIn ||
    userStatus === "pending" ||
    (userStatus === "success" && !!userData);

  if (!isLoading && userStatus === "error") {
    return (
      <ContentBox title="Connection interrupted">
        <p className="p-4">We couldn&apos;t load your account. Please try again.</p>
        <Button className="m-4" onClick={() => void utils.profile.getUser.invalidate()}>
          Try again
        </Button>
      </ContentBox>
    );
  }

  return <RegisterForm isLoading={isLoading} />;
}

const stages = ["Identity", "Appearance", "Bloodline", "Arrival"] as const;

/**
 * The registration form component.
 * Holds the form and its mutations; each step subscribes only to the fields it shows, so a
 * change re-renders that step rather than the whole form.
 */
const RegisterForm: React.FC<{ isLoading: boolean }> = ({ isLoading }) => {
  const applyLayout = useApplyLayoutChoice();
  // tRPC utility
  const utils = api.useUtils();

  // Clerk user id, stored as the new character's userId (for GTM event)
  const { userId, updateUser } = useUserInfo();

  // Read when a character is created, to tell a first-time player from another account
  const clerk = useClerk();

  // The new character's portrait is painted in the background and shown when it lands.
  // It starts before the new profile is loaded, and that read may or may not include the
  // portrait's reputation charge, so only the confirmed portrait URLs are applied.
  const createAvatar = api.avatar.createAvatar.useMutation({
    // Background generation: a transport failure keeps the default silhouette without an unsolicited toast.
    meta: { handlesTransportError: true },
    onSuccess: async (data) => {
      if (data.success && data.userPatch) await updateUser(data.userPatch);
    },
  });

  // Why the last submission failed, kept on the final step after the toast has gone
  const [failureMessage, setFailureMessage] = useState<string>();

  // Create character mutation. The global mutation error handler keeps showing its toast,
  // which a caller's onError would replace, so the failure is read in onSettled.
  const { mutate: createCharacter, isPending } =
    api.register.createCharacter.useMutation({
      onSuccess: async (data) => {
        if (data.success) {
          // Publish the confirmed receipt before cache reconciliation can fail.
          trackConversion("register", data.registrationId ?? userId ?? undefined);
          claimFirstSessionReplay({
            userId: data.registrationId,
            isFirstAccount: data.isFirstAccount,
            otherDeviceAccounts: clerk.client?.sessions.filter(
              (session) => session.user?.id !== data.registrationId,
            ).length,
            identityCreatedAt: clerk.user?.createdAt,
          });
          if (data.isAdClickLinked) markAdClickLinked();
          if (userId) resetCharacterPresentation(userId);
          // Started beside the profile read rather than after it.
          createAvatar.mutate();
          applyLayout("sector");
          await utils.profile.getUser.invalidate();
        } else {
          showMutationToast(data, { hideSuccess: true, hideError: true });
        }
      },
      onSettled: (data, error) => setFailureMessage(getFailureMessage(data, error)),
    });

  // Prepare initial randomized defaults for style-related fields
  // Using useState with lazy initialization to ensure values are computed only once
  // Note: the prerendered HTML is always the loading state, which shows no field, so
  // randomizing here causes no hydration mismatch
  const { options: featureOptions } = useCharacterFeatureOptions();
  const [initialFormValues] = useState(() => getRandomizedFormValues(featureOptions));

  // Form handling
  const form = useForm({
    mode: "all",
    reValidateMode: "onChange",
    criteriaMode: "all",
    resolver: zodResolver(registrationSchema),
    defaultValues: {
      username: "",
      gender: initialFormValues.gender,
      hair_color: initialFormValues.hair_color,
      eye_color: initialFormValues.eye_color,
      skin_color: initialFormValues.skin_color,
      face: initialFormValues.face,
      hairstyle: initialFormValues.hairstyle,
      facialHair: "None",
      scar: false,
      tattoo: false,
      starterClothing: initialFormValues.starterClothing,
      bloodlineId: undefined,
      musicOn: true,
      sfxOn: true,
      buttonSfxOn: true,
      playedBefore: false,
    },
  });

  // Set localStorage-based values once mounted (can't access localStorage during SSR/initial render)
  useEffect(() => {
    form.setValue("musicOn", getLocalStorageBoolean("musicOn", true));
    form.setValue("sfxOn", getLocalStorageBoolean("sfxOn", true));
    form.setValue("buttonSfxOn", getLocalStorageBoolean("buttonSfxOn", true));
  }, [form]);

  // If we have local storage referrer, set it as default value
  useEffect(() => {
    const referrer = safeLocalStorageGetItem("ref");
    if (referrer) {
      form.setValue("recruiter_userid", referrer);
    }
  }, [form]);

  const [step, setStep] = useState(0);

  // Handle form submission. An invalid submit returns to the first step with an error,
  // where each field shows its message inline.
  const handleCreateCharacter = form.handleSubmit(
    (data) =>
      createCharacter({
        ...data,
        marketingConsent: readMarketingConsent(),
        adClickId: readStoredAdClick(),
        metaTracking: readMetaTracking(),
      }),
    (errors) => {
      const invalid = firstInvalidRegistrationStep(Object.keys(errors));
      if (!invalid) return;
      setStep(invalid.step);
      form.setError("root.validation", {
        message: `Step ${invalid.step + 1}: please check ${invalid.labels.join(", ")}`,
      });
    },
  );

  /** Enter advances the current step; only the agreement step submits the whole form. */
  const handleStepSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isLoading || isPending) return;
    if (step === stages.length - 1) {
      void handleCreateCharacter(event);
      return;
    }
    const values = form.getValues();
    const invalidFields = (Object.keys(values) as (keyof typeof values)[]).filter(
      (field) => form.getFieldState(field).error,
    );
    if (registrationStepReadiness(values, invalidFields)[step]) setStep(step + 1);
  };

  // A rejected submission keeps the agreements and the player's selections.
  return (
    <main className="dark relative isolate flex h-dvh overflow-y-auto bg-slate-950 px-4 py-6 text-amber-50">
      <Image
        src={IMG_WALLPAPER_HORIZON}
        alt=""
        fill
        priority
        className="-z-20 object-cover object-center"
      />
      <div className="absolute inset-0 -z-10 bg-linear-to-t from-slate-950 via-slate-950/60 to-slate-900/35" />
      <div className="relative m-auto w-full max-w-[960px]">
        <Form {...form}>
          <FormErrorSummary form={form} />
          <form
            onSubmit={handleStepSubmit}
            className={cn(
              "grid items-center gap-4 md:grid-cols-[2fr_3fr] md:gap-10",
              isPending && "invisible",
            )}
          >
            <div className="flex flex-col items-center gap-3 text-center">
              <h1 className="font-serif text-3xl font-bold text-shadow-lg md:text-5xl">
                Create your ninja
              </h1>
              {!isLoading && <RegistrationPreview form={form} />}
            </div>
            <RegisterSteps
              current={step + 1}
              setStep={setStep}
              form={form}
              isLoading={isLoading}
              failureMessage={failureMessage}
            />
          </form>
        </Form>
        {isPending && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader explanation="Creating character..." />
          </div>
        )}
      </div>
    </main>
  );
};

/** Keep the preview mounted while fields change and the player moves between steps. */
const RegisterSteps: React.FC<{
  current: number;
  setStep: (step: number) => void;
  form: RegisterFormApi;
  isLoading: boolean;
  failureMessage: string | undefined;
}> = ({ current, setStep, form, isLoading, failureMessage }) => {
  const options = useStarterBloodlines();
  return (
    <section className="world-glass min-w-0 p-4 sm:p-7 [&_[role=checkbox]]:size-6 [&_[role=combobox]]:min-h-12 [&_label]:text-base [&_p]:text-base">
      <ol
        aria-label="Character creation"
        className="mb-4 flex border-b border-amber-200/20"
      >
        {stages.map((label, index) => (
          <li
            key={label}
            aria-current={index + 1 === current ? "step" : undefined}
            className={cn(
              "flex-1 border-b-2 py-3 text-center text-sm font-semibold sm:text-base",
              index + 1 === current
                ? "border-amber-300 text-amber-200"
                : "border-transparent text-slate-300",
            )}
          >
            {index + 1 < current && <Check className="mr-1 inline size-4" />}
            {label}
          </li>
        ))}
      </ol>
      {isLoading ? (
        <Loader explanation="Loading page..." />
      ) : (
        <>
          <div hidden={current !== 1} className="flex flex-col gap-4">
            <IdentityStep form={form} />
          </div>
          <div hidden={current !== 2}>
            <AppearanceStep form={form} />
          </div>
          <div hidden={current !== 3}>
            <BloodlineStep form={form} options={options} />
          </div>
          <div hidden={current !== 4} className="flex flex-col items-center gap-4">
            <ArrivalSummary form={form} options={options} />
            <AgreementStep form={form} failureMessage={failureMessage} />
          </div>
        </>
      )}
      {!isLoading && (
        <div className="mt-5 flex items-center justify-between gap-3">
          {current > 1 && (
            <Button variant="ghost" type="button" onClick={() => setStep(current - 2)}>
              <ArrowLeft /> Back
            </Button>
          )}
          {current < stages.length && (
            <NextStepButton
              form={form}
              current={current}
              onNext={() => setStep(current)}
            />
          )}
        </div>
      )}
    </section>
  );
};

/** Step 1: username and gender */
const IdentityStep: React.FC<{ form: RegisterFormApi }> = ({ form }) => {
  // Handle username changes
  const watchUsername = useWatch({
    control: form.control,
    name: "username",
    defaultValue: "",
  });

  const debouncedUsername = useDebouncedValue(watchUsername);

  // Checking for unique username
  const { data: databaseUsername } = api.profile.getUsername.useQuery(
    { username: debouncedUsername },
    { enabled: debouncedUsername.length >= 2 && watchUsername === debouncedUsername },
  );

  // If selected username found in database, set error. If not, clear error.
  useEffect(() => {
    const usernameError = form.getFieldState("username").error;
    if (watchUsername === debouncedUsername && databaseUsername) {
      if (!usernameError) {
        form.setError("username", {
          type: "custom",
          message: "The selected username already exists in the database",
        });
      }
    } else if (usernameError?.type === "custom") {
      form.clearErrors("username");
    }
  }, [watchUsername, debouncedUsername, databaseUsername, form]);

  return (
    <div className="flex w-full flex-wrap items-center gap-4">
      <p className="w-full basis-full text-center font-bold">
        Choose the name other players will see.
      </p>
      <FormField
        control={form.control}
        name="username"
        render={({ field }) => (
          <FormItem className="w-full basis-full">
            <FormLabel>Select username</FormLabel>
            <FormControl>
              <Input className="h-14 text-3xl" {...field} placeholder="ninja name" />
            </FormControl>
            <div className="flex flex-row">
              <FormDescription className="grow">
                Limit of two accounts per person.
              </FormDescription>
              <FormMessage />
            </div>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="gender"
        render={({ field }) => (
          <div className="flex w-full flex-row items-center">
            <FormItem className="w-full">
              <FormLabel>Select gender</FormLabel>
              <Select onValueChange={field.onChange} value={field.value ?? ""}>
                <FormControl>
                  <SelectTrigger className="h-14 text-3xl">
                    <SelectValue placeholder={`None`} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {genders.map((gender, i) => (
                    <SelectItem key={`${gender}-${i}`} value={gender}>
                      {gender}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex flex-row">
                <FormMessage />
              </div>
            </FormItem>
          </div>
        )}
      />
    </div>
  );
};

/** Preview unsaved gender, colour and trait choices through the same resolver as saved characters. */
const RegistrationPreview: React.FC<{ form: RegisterFormApi }> = ({ form }) => {
  const [gender, hair, eyes, skin] = useWatch({
    control: form.control,
    name: ["gender", "hair_color", "eye_color", "skin_color"],
  });
  const [face, hairstyle, facialHair, scar, tattoo, starterClothing] = useWatch({
    control: form.control,
    name: ["face", "hairstyle", "facialHair", "scar", "tattoo", "starterClothing"],
  });

  return (
    <CharacterPreview
      className="w-[min(51vw,23dvh)] md:w-[min(28vw,39vh)] max-w-[340px] [&_button]:min-h-12 [&_button]:min-w-12 [&_button]:text-base [&_button]:text-amber-100 [&_figcaption]:text-base [&_figcaption]:text-amber-50 [&_[role=img]]:bg-transparent"
      allowHeadZoom
      initialFocus="head"
      user={{
        gender,
        spriteWardrobe: {
          clothing: starterClothing,
          accessories: defaultSpriteAccessories,
        },
        attributes: [
          face,
          hairstyle,
          ...(facialHair === "None" ? [] : [facialHair]),
          ...(scar ? ["Scar"] : []),
          ...(tattoo ? ["Tattoo"] : []),
          `${hair} hair`,
          `${eyes} eyes`,
          `${skin} skin`,
        ].filter((value): value is string => !!value),
      }}
    />
  );
};

/** Edit traits on the same live model used for identity and final review. */
const AppearanceStep: React.FC<{ form: RegisterFormApi }> = ({ form }) => {
  const [face, hairstyle, facialHair, scar, tattoo, starterClothing] = useWatch({
    control: form.control,
    name: ["face", "hairstyle", "facialHair", "scar", "tattoo", "starterClothing"],
  });
  return (
    <div className="@container">
      <div className="grid gap-4">
        <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 @xl:grid-cols-3">
          {(
            [
              ["hair_color", "Hair color", colors],
              ["eye_color", "Eye color", eyeColors],
              ["skin_color", "Skin color", skin_colors],
            ] as const
          ).map(([name, label, options]) => (
            <FormField
              key={name}
              control={form.control}
              name={name}
              render={({ field }) => (
                <FormItem className="min-w-0 gap-1">
                  <FormLabel>{label}</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? ""}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={`None`} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {options.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          ))}

          <div className="col-span-2 @xl:col-span-3">
            <CharacterFeatureFields
              value={{ face, hairstyle, facialHair, scar, tattoo }}
              onChange={(patch) => {
                for (const [name, value] of Object.entries(patch))
                  form.setValue(name as keyof typeof patch, value, {
                    shouldValidate: true,
                    shouldDirty: true,
                  });
              }}
            />
          </div>
        </div>
        <div className="min-w-0 border-t pt-3">
          <StarterClothingFields
            value={starterClothing}
            onChange={(value) =>
              form.setValue("starterClothing", value, {
                shouldValidate: true,
                shouldDirty: true,
              })
            }
          />
        </div>
      </div>
    </div>
  );
};

/** Step 3: starting bloodline */
const useStarterBloodlines = () => {
  // Fetch D-ranked bloodlines
  const {
    data: bloodlines,
    isPending,
    refetch,
    isFetching,
  } = api.bloodline.getAll.useInfiniteQuery(
    { rank: "D", hidden: false, limit: 500 },
    { getNextPageParam: (lastPage) => lastPage.nextCursor },
  );

  const allBloodlines = React.useMemo(() => {
    return bloodlines?.pages
      .flatMap((page) => page.data)
      .map((bloodline) => ({
        ...bloodline,
        type: "bloodline" as const,
      }));
  }, [bloodlines]);

  return { allBloodlines, isPending, isFetching, refetch };
};

const BloodlineStep: React.FC<{
  form: RegisterFormApi;
  options: ReturnType<typeof useStarterBloodlines>;
}> = ({ form, options }) => {
  const selectedId = useWatch({ control: form.control, name: "bloodlineId" });
  const { allBloodlines, isPending, isFetching, refetch } = options;
  const selected = allBloodlines?.find((item) => item.id === selectedId);
  return (
    <div className="flex flex-col gap-4">
      <div className="font-semibold text-lg">Choose a bloodline</div>
      <p className="text-slate-200">
        Select a crest to see its effects. You can switch after graduation.
      </p>
      <FormField
        control={form.control}
        name="bloodlineId"
        render={({ field }) => (
          <FormItem>
            <FormControl>
              <div>
                {allBloodlines && allBloodlines.length > 0 ? (
                  <ActionSelector
                    items={allBloodlines}
                    selectedId={field.value}
                    onClick={(bloodlineId) => {
                      field.onChange(bloodlineId);
                    }}
                    showLabels
                    emptyText="No D-ranked bloodlines available"
                    showInfoIcon
                    gridClassNameOverwrite="grid grid-cols-4 gap-2 text-base font-semibold sm:gap-3"
                  />
                ) : isPending || isFetching ? (
                  <Loader explanation="Loading bloodlines..." />
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void refetch()}
                  >
                    Bloodlines unavailable. Try again
                  </Button>
                )}
              </div>
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      {selected && (
        <p role="status" className="text-center font-semibold text-amber-100">
          {selected.name} ·{" "}
          {effectRows(selected.effects, 1)
            .map((row) => effectText(row).title)
            .join(" · ")}
        </p>
      )}
    </div>
  );
};

/** Review the actual choices without moving back through the form. */
function ArrivalSummary({
  form,
  options,
}: {
  form: RegisterFormApi;
  options: ReturnType<typeof useStarterBloodlines>;
}) {
  const [username, id] = useWatch({
    control: form.control,
    name: ["username", "bloodlineId"],
  });
  const bloodline = options.allBloodlines?.find((item) => item.id === id);
  return (
    <div className="text-center">
      <p className="font-serif font-bold text-xl text-amber-200">
        {username} · {bloodline?.name}
      </p>
      <p>Meet Lemu at the Ninja Academy in Horizon.</p>
    </div>
  );
}

/** Step 4: agreements and submit */
const AgreementStep: React.FC<{
  form: RegisterFormApi;
  failureMessage: string | undefined;
}> = ({ form, failureMessage }) => (
  <>
    <div className="w-full">
      <FormField
        control={form.control}
        name="read_tos"
        render={({ field }) => (
          <FormItem className="flex flex-row space-x-3 space-y-0 py-3">
            <FormControl>
              <Checkbox checked={field.value} onCheckedChange={field.onChange} />
            </FormControl>
            <div className="space-y-1 leading-none">
              <FormLabel>
                <Link
                  className="text-base hover:opacity-70 sm:text-lg"
                  href="https://app.termly.io/document/terms-of-service/71d95c2f-d6eb-4e3c-b480-9f0b9bb87830"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {" "}
                  I have read & agree to the Terms of Service
                </Link>
              </FormLabel>
              <FormMessage />
            </div>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="read_privacy"
        render={({ field }) => (
          <FormItem className="flex flex-row space-x-3 space-y-0 py-3">
            <FormControl>
              <Checkbox checked={field.value} onCheckedChange={field.onChange} />
            </FormControl>
            <div className="space-y-1 leading-none">
              <FormLabel>
                <Link
                  className="text-base hover:opacity-70 sm:text-lg"
                  href="https://app.termly.io/document/privacy-policy/9fea0bba-1061-47c0-8f28-0f724f06cc0e"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  I have read & agree to the Privacy Policy
                </Link>
              </FormLabel>
              <FormMessage />
            </div>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="read_earlyaccess"
        render={({ field }) => (
          <FormItem className="flex flex-row space-x-3 space-y-0 py-3">
            <FormControl>
              <Checkbox checked={field.value} onCheckedChange={field.onChange} />
            </FormControl>
            <div className="space-y-1 leading-none">
              <FormLabel className="text-base sm:text-lg">
                I accept that this is a constantly changing game
              </FormLabel>
              <FormDescription>
                Things (even if purchased with real money) may radically change over
                time
              </FormDescription>
              <FormMessage />
            </div>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="playedBefore"
        render={({ field }) => (
          <FormItem className="border-t border-amber-200/30 flex flex-row space-x-3 space-y-0 py-3">
            <FormControl>
              <Checkbox checked={!!field.value} onCheckedChange={field.onChange} />
            </FormControl>
            <div className="space-y-1 leading-none">
              <FormLabel className="text-base sm:text-lg">
                I&apos;ve played before
              </FormLabel>
              <FormDescription>
                Fewer pointers, and you can skip the Academy Trials with Express Trials
              </FormDescription>
            </div>
          </FormItem>
        )}
      />
    </div>
    <div className="flex w-full flex-col gap-4">
      {failureMessage && (
        <p
          role="alert"
          className="border-destructive rounded-md border-2 p-3 text-center font-bold"
        >
          {failureMessage}
        </p>
      )}
      <Button id="create" type="submit" className="w-full" decoration="gold" size="xl">
        Enter Horizon <ArrowRight />
      </Button>
    </div>
  </>
);

/** Explain the next choice even when the current step is incomplete. */
const NextStepButton: React.FC<{
  form: RegisterFormApi;
  current: number;
  onNext: () => void;
}> = ({ form, current, onNext }) => {
  const isReady = useIsStepReady(form, current);
  return (
    <Button
      className="min-h-14 w-full text-lg sm:w-auto sm:ml-auto"
      type="button"
      disabled={!isReady}
      onClick={onNext}
    >
      {["Customize appearance", "Choose bloodline", "Review character"][current - 1]}{" "}
      <ArrowRight />
    </Button>
  );
};

/** Whether the one-based current step's fields are filled and valid */
const useIsStepReady = (form: RegisterFormApi, current: number) => {
  const values = useWatch({ control: form.control });
  const { errors } = useFormState({ control: form.control });
  const readiness = registrationStepReadiness(values, Object.keys(errors));
  return readiness[current - 1] ?? false;
};

/** The reason a settled submission failed, in words the player can act on */
const getFailureMessage = (
  data: { success: boolean; message: string } | undefined,
  error: { message: string } | null,
) => {
  if (error) {
    return isRetryableTrpcError(error)
      ? "We could not confirm whether your character was created. Refresh the page to check before trying again."
      : error.message;
  }
  return data && !data.success ? data.message : undefined;
};

/** Helper to get boolean from localStorage with default */
const getLocalStorageBoolean = (key: string, defaultValue: boolean): boolean => {
  const value = safeLocalStorageGetItem(key);
  if (value === null) return defaultValue;
  return value === "true";
};

/** Helper to get randomized initial form values */
const getRandomizedFormValues = (
  options: ReturnType<typeof useCharacterFeatureOptions>["options"],
) => {
  return {
    face: getRandomElement(options.face) ?? "Hard features",
    hairstyle: getRandomElement(options.hairstyle) ?? "Bald",
    starterClothing: (
      getRandomElement(starterClothingPalettes) ?? starterClothingPalettes[0]
    ).clothing,
    hair_color: getRandomElement(colors) ?? colors[0],
    eye_color: getRandomElement(eyeColors) ?? eyeColors[0],
    skin_color: getRandomElement(skin_colors) ?? skin_colors[0],
    gender: genders[secureRandomInt(genders.length)] ?? genders[0],
  };
};

type RegisterFormApi = UseFormReturn<
  z.input<typeof registrationSchema>,
  unknown,
  RegistrationSchema
>;
