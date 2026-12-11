'use client';

import { useState } from 'react';
import { SLOT_MINUTES, type DoctorProfile } from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { SelectField, TextAreaField } from '@/components/ui/Inputs';
import { Loaded } from '@/components/ui/ListView';
import { errorText, useAction, useResource } from '@/lib/api/hooks';
import { CITIES, SPECIALTIES } from '@/lib/catalog';

const splitList = (value: string) =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

export function ProfileForm() {
  const me = useResource<{ doctorProfile?: DoctorProfile }>('/me');
  return (
    <>
      <PageHeader title="Public profile" description="What patients see when they search." />
      <Loaded state={me}>
        {me.data?.doctorProfile ? (
          <Form profile={me.data.doctorProfile} />
        ) : (
          <Alert>Your public profile is not set up yet. Please contact an admin.</Alert>
        )}
      </Loaded>
    </>
  );
}

function Form({ profile }: { profile: DoctorProfile }) {
  // The version these edits started from: a change made elsewhere then shows as a conflict.
  const [version, setVersion] = useState(profile.version);
  const [specialty, setSpecialty] = useState(profile.specialty);
  const [city, setCity] = useState(profile.city);
  const [qualifications, setQualifications] = useState(profile.qualifications.join(', '));
  const [experience, setExperience] = useState(String(profile.experienceYears));
  const [fee, setFee] = useState(String(profile.feePaise / 100));
  const [slotMinutes, setSlotMinutes] = useState(String(profile.slotMinutes));
  const [bio, setBio] = useState(profile.bio ?? '');

  const save = useAction((api) =>
    api.send<DoctorProfile>('PATCH', '/doctors/me/profile', {
      body: {
        specialty,
        city,
        qualifications: splitList(qualifications),
        experienceYears: Number(experience),
        feePaise: Math.round(Number(fee) * 100),
        slotMinutes: Number(slotMinutes),
        bio: bio.trim(),
        expectedVersion: version,
      },
    }),
  );

  return (
    <Card>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(undefined, { onSuccess: (updated) => setVersion(updated.version) });
        }}
      >
        <SelectField
          label="Specialty"
          value={specialty}
          onChange={(e) => setSpecialty(e.target.value)}
        >
          {[...new Set([...SPECIALTIES, profile.specialty])].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </SelectField>
        <SelectField label="City" value={city} onChange={(e) => setCity(e.target.value)}>
          {[...new Set([...CITIES, profile.city])].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </SelectField>
        <Field
          label="Qualifications"
          hint="Separate with commas"
          required
          value={qualifications}
          onChange={(e) => setQualifications(e.target.value)}
        />
        <Field
          label="Years of experience"
          type="number"
          min={0}
          max={70}
          required
          value={experience}
          onChange={(e) => setExperience(e.target.value)}
        />
        <Field
          label="Fee (₹)"
          type="number"
          min={0}
          max={10000}
          hint="Applies to new bookings only"
          required
          value={fee}
          onChange={(e) => setFee(e.target.value)}
        />
        <SelectField
          label="Visit length"
          value={slotMinutes}
          onChange={(e) => setSlotMinutes(e.target.value)}
        >
          {SLOT_MINUTES.map((m) => (
            <option key={m} value={m}>
              {m} minutes
            </option>
          ))}
        </SelectField>
        <div className="sm:col-span-2">
          <TextAreaField
            label="About you"
            maxLength={1000}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
        </div>
        <div className="flex flex-col items-start gap-3 sm:col-span-2">
          {save.error ? <Alert>{errorText(save.error)}</Alert> : null}
          {save.isSuccess ? <Alert tone="success">Your profile was saved.</Alert> : null}
          <Button type="submit" busy={save.isPending}>
            Save profile
          </Button>
        </div>
      </form>
    </Card>
  );
}
