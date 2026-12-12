require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'ForvalteCapacitor'
  s.version = package['version']
  s.summary = package['description']
  s.license = package['license']
  s.homepage = 'https://forvalte.com'
  s.author = 'Ingreio'
  s.source = { :git => 'https://github.com/ingreio/forvalte-capacitor.git', :tag => "v#{s.version}" }
  s.source_files = 'ios/Plugin/**/*.swift'
  s.ios.deployment_target = '15.0'
  s.dependency 'Capacitor'
  s.swift_version = '5.9'
end
