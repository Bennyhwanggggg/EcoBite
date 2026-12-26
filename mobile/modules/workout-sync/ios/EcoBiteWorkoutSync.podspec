Pod::Spec.new do |s|
  s.name           = 'EcoBiteWorkoutSync'
  s.version        = '1.0.0'
  s.summary        = 'Read-only workouts from Apple Health'
  s.homepage       = 'https://github.com/Bennyhwanggggg/EcoBite'
  s.license        = { :type => 'MIT' }
  s.author         = 'EcoBite'
  s.source         = { :git => s.homepage }
  s.platform       = :ios, '16.4'
  s.swift_version  = '5.9'
  s.source_files   = '**/*.swift'
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'HealthKit'
end
