import { useState } from 'react';
import Input from '../common/Input.jsx';
import {
  BUSINESS_CATEGORIES,
  BUSINESS_STATES,
  BUSINESS_TYPES,
  EMPTY_BUSINESS_FORM,
} from '../../data/businessesDemoData.js';

function validateBusiness(values, businessCategories) {
  const errors = {};
  const requiredFields = [
    'businessName',
    'category',
    'businessType',
    'state',
    'district',
    'city',
    'pincode',
    'fullAddress',
    'registrationNumber',
  ];

  requiredFields.forEach((field) => {
    if (!String(values[field] ?? '').trim()) {
      errors[field] = 'This field is required.';
    }
  });

  if (values.businessName.trim() && values.businessName.trim().length < 2) {
    errors.businessName = 'Enter a business name with at least 2 characters.';
  }
  if (values.category && !businessCategories.includes(values.category)) {
    errors.category = 'Select a category from the list.';
  }
  if (values.businessType && !BUSINESS_TYPES.includes(values.businessType)) {
    errors.businessType = 'Select a business type from the list.';
  }
  if (values.state && !BUSINESS_STATES.includes(values.state)) {
    errors.state = 'Select a state from the list.';
  }
  if (values.pincode.trim() && !/^\d{6}$/.test(values.pincode.trim())) {
    errors.pincode = 'Enter a valid 6-digit pincode.';
  }

  return errors;
}

function BusinessForm({ business, onCancel, onSubmit, categories = [] }) {
  const [values, setValues] = useState(() => ({ ...EMPTY_BUSINESS_FORM, ...business }));
  const [errors, setErrors] = useState({});
  const isEditing = Boolean(business);
  const businessCategories = categories.length > 0 ? categories : BUSINESS_CATEGORIES;

  function updateField(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: '' }));
  }

  function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateBusiness(values, businessCategories);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      ...values,
      businessName: values.businessName.trim(),
      description: values.description.trim(),
      district: values.district.trim(),
      city: values.city.trim(),
      pincode: values.pincode.trim(),
      fullAddress: values.fullAddress.trim(),
      registrationNumber: values.registrationNumber.trim(),
    });
  }

  function renderSelect({ name, label, options, placeholder }) {
    const errorId = `${name}-error`;

    return (
      <div className="business-form-field">
        <label className="form-label" htmlFor={name}>{label} <span aria-hidden="true">*</span></label>
        <div className={`business-select-wrap${errors[name] ? ' business-select-wrap--error' : ''}`}>
          <select
            aria-describedby={errors[name] ? errorId : undefined}
            aria-invalid={Boolean(errors[name])}
            id={name}
            name={name}
            onChange={updateField}
            value={values[name]}
          >
            <option value="">{placeholder}</option>
            {options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
        {errors[name] && <p className="field-error" id={errorId} role="alert">{errors[name]}</p>}
      </div>
    );
  }

  return (
    <form className="business-form" noValidate onSubmit={handleSubmit}>
      <div className="business-form-grid">
        <Input
          autoComplete="organization"
          className="business-form-field business-form-field--wide"
          error={errors.businessName}
          id="business-name"
          label={<>Business Name <span aria-hidden="true">*</span></>}
          name="businessName"
          onChange={updateField}
          placeholder="e.g. Acme Industries Pvt. Ltd."
          value={values.businessName}
        />

        {renderSelect({
          name: 'category',
          label: 'Category',
          options: businessCategories,
          placeholder: 'Choose a category',
        })}
        {renderSelect({
          name: 'businessType',
          label: 'Business Type',
          options: BUSINESS_TYPES,
          placeholder: 'Choose a business type',
        })}

        <div className="business-form-field business-form-field--wide">
          <label className="form-label" htmlFor="business-description">Description</label>
          <textarea
            id="business-description"
            maxLength={500}
            name="description"
            onChange={updateField}
            placeholder="Briefly describe your business (optional)"
            rows={3}
            value={values.description}
          />
          <span className="business-character-count">{values.description.length}/500</span>
        </div>

        {renderSelect({
          name: 'state',
          label: 'State',
          options: BUSINESS_STATES,
          placeholder: 'Choose a state',
        })}
        <Input
          className="business-form-field"
          error={errors.district}
          id="business-district"
          label={<>District <span aria-hidden="true">*</span></>}
          name="district"
          onChange={updateField}
          placeholder="Enter district"
          value={values.district}
        />
        <Input
          className="business-form-field"
          error={errors.city}
          id="business-city"
          label={<>City <span aria-hidden="true">*</span></>}
          name="city"
          onChange={updateField}
          placeholder="Enter city"
          value={values.city}
        />
        <Input
          autoComplete="postal-code"
          className="business-form-field"
          error={errors.pincode}
          id="business-pincode"
          inputMode="numeric"
          label={<>Pincode <span aria-hidden="true">*</span></>}
          maxLength={6}
          name="pincode"
          onChange={updateField}
          placeholder="6-digit pincode"
          value={values.pincode}
        />
        <div className="business-form-field business-form-field--wide">
          <label className="form-label" htmlFor="business-address">Full Address <span aria-hidden="true">*</span></label>
          <textarea
            aria-describedby={errors.fullAddress ? 'business-address-error' : undefined}
            aria-invalid={Boolean(errors.fullAddress)}
            className={errors.fullAddress ? 'business-textarea--error' : ''}
            id="business-address"
            name="fullAddress"
            onChange={updateField}
            placeholder="Building, street, locality and nearby landmark"
            rows={3}
            value={values.fullAddress}
          />
          {errors.fullAddress && <p className="field-error" id="business-address-error" role="alert">{errors.fullAddress}</p>}
        </div>
        <Input
          className="business-form-field business-form-field--wide"
          error={errors.registrationNumber}
          id="business-registration"
          label={<>Registration Number <span aria-hidden="true">*</span></>}
          name="registrationNumber"
          onChange={updateField}
          placeholder="Enter your registration number"
          value={values.registrationNumber}
        />
      </div>

      <div className="business-form-footer">
        <span>Fields marked <strong>*</strong> are required.</span>
        <div>
          <button className="business-secondary-button" onClick={onCancel} type="button">Cancel</button>
          <button className="business-primary-button" type="submit">
            {isEditing ? 'Save Changes' : 'Add Business'}
          </button>
        </div>
      </div>
    </form>
  );
}

export default BusinessForm;
