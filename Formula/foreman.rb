# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.25"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.25/foreman-darwin-arm64.tar.gz"
      sha256 "0d86906ec32f6f764b3e76b6c9348d592c0aeb29f8df6623f3cf180d62a0fa3f"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.25/foreman-darwin-x64.tar.gz"
      sha256 "8187cd84125f103fdc7a9a01f3715c3058c6813e384f958d0fe6600c65a4cba1"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.25/foreman-linux-arm64.tar.gz"
      sha256 "2b68b0e1dad97b358dcc2c2ad83b2803e557c67dfdd821ec1af6a420a4694f9c"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.25/foreman-linux-x64.tar.gz"
      sha256 "9f719dc24d48dfccd8506775b45c9c574c2157d148adf06939eb83bdb2e2eaf7"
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
