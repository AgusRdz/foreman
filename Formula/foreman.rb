# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.41"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.41/foreman-darwin-arm64.tar.gz"
      sha256 "ed1222ed69fb28b76890d1eca8c92616ccf2ae6132be65b55cc3d1fd9fe3c644"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.41/foreman-darwin-x64.tar.gz"
      sha256 "4933735cb668ecb40aede918aab359e8f8793ead5053fb22d12cc64bba3633f9"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.41/foreman-linux-arm64.tar.gz"
      sha256 "a2c65a5b5d70f69af7499d5799170e9399374d329743101afe4d6d333d7e8008"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.41/foreman-linux-x64.tar.gz"
      sha256 "e768a3c6decb821310e7166f05270e8305a1503c0206899af93880686fb78256"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
