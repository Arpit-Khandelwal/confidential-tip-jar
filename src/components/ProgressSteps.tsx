import React from 'react';

type StepStatus = 'pending' | 'active' | 'completed' | 'error';

interface ProgressStepsProps {
  currentStep: number;
  steps: string[];
  status: 'idle' | 'processing' | 'error' | 'success';
}

export default function ProgressSteps({ currentStep, steps, status }: ProgressStepsProps) {
  return (
    <div className="w-full py-4">
      <div className="flex items-center justify-between relative">
        <div className="absolute left-0 top-1/2 transform -translate-y-1/2 w-full h-1 bg-gray-200 dark:bg-gray-700 -z-10"></div>
        <div 
          className="absolute left-0 top-1/2 transform -translate-y-1/2 h-1 bg-amber-500 transition-all duration-500 -z-10"
          style={{ width: `${(currentStep / (steps.length - 1)) * 100}%` }}
        ></div>
        
        {steps.map((step, index) => {
          let stepStatus: StepStatus = 'pending';
          if (index < currentStep) stepStatus = 'completed';
          else if (index === currentStep) stepStatus = status === 'error' ? 'error' : 'active';
          
          return (
            <div key={index} className="flex flex-col items-center">
              <div 
                className={`w-8 h-8 rounded-full flex items-center justify-center border-2 bg-white dark:bg-gray-800 transition-colors duration-300
                  ${stepStatus === 'completed' ? 'border-amber-500 bg-amber-500 text-white' : ''}
                  ${stepStatus === 'active' ? 'border-amber-500 text-amber-500' : ''}
                  ${stepStatus === 'pending' ? 'border-gray-300 dark:border-gray-600 text-gray-300' : ''}
                  ${stepStatus === 'error' ? 'border-red-500 text-red-500' : ''}
                `}
              >
                {stepStatus === 'completed' ? (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <span className="text-sm font-bold">{index + 1}</span>
                )}
              </div>
              <span className={`text-xs mt-2 font-medium ${
                stepStatus === 'active' || stepStatus === 'completed' ? 'text-amber-600 dark:text-amber-400' : 'text-gray-500'
              }`}>
                {step}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
